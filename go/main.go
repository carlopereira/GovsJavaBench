package main

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
)

const capacity = 64

var ctx = context.Background()
var db [capacity]*pgx.Conn
var mix = []string{"profile", "portfolio", "profile", "issue", "profile", "portfolio", "profile", "transfer", "profile", "edit"}
var queries = map[string]string{}

func check(err error) {
	if err != nil {
		panic(err)
	}
}

type source struct {
	i, n int
	buf  bytes.Buffer
}

func (s *source) Read(p []byte) (int, error) {
	if s.buf.Len() == 0 {
		if s.i == s.n {
			return 0, io.EOF
		}
		end := min(s.i+256, s.n)
		for s.i < end {
			s.i++
			i := s.i
			state, consent := "SC", "f"
			if i%2 == 0 {
				state, consent = "SP", "t"
			}
			status := "active"
			if i%7 == 0 {
				status = "pending"
			}
			fmt.Fprintf(&s.buf, "%d\t%d\tCliente %d\tc%d@erp.test\tDOC%d\t5511%d\tCidade %d\t%s\t%d\tRua %d\t%d\tBR\t1985-05-%d\t2025-03-%d\t%s\tS%d\t%s\tBRL\t%d\t10000000\t%d\t%d.25\t%d\tAC%d\tP%d\t%d\t%d\t%d\t{\"channel\":%d}\tCadastro sintético %d\t0\t%t\n",
				i, i%100, i, i, i, 10000000+i, i%300, state, 10000000+i, i%900, i%500, i%28+1, i%28+1, status, i%13, consent, 50000+i%800000, i%10, i%900, i%60, i, i%4, i%95, i%1200, i*103, i%5, i, i%7 != 0)
		}
	}
	return s.buf.Read(p)
}

func execute(w int, phase string, n, i int) int64 {
	op := phase
	id := 1 + (2030+104729*i)%n
	key := i + 1
	if phase == "mixed" {
		op = mix[i%10]
		key += 1000000
	}
	args := []any{id}
	expected := 1
	switch op {
	case "portfolio":
		args = []any{id, min(id, n-2000)}
		expected = 20
	case "report":
		lo := min(id, n-999)
		args = []any{lo, lo + 999}
		expected = 10
	case "issue":
		args = []any{id, key, id, id}
	case "settle":
		args = []any{key}
	case "transfer":
		args = []any{id, 1 + (id+96)%n, key, 1 + id%5000}
		expected = 2
	}
	rows, err := db[w].Query(ctx, queries[op], args...)
	check(err)
	var sum int64
	for rows.Next() {
		var h int64
		var s string
		check(rows.Scan(&h, &s))
		for _, c := range s {
			h = (h*31 + int64(c)) & 0x7fffffff
		}
		sum += h
		expected--
	}
	check(rows.Err())
	if expected != 0 {
		panic("cardinality " + op)
	}
	return sum
}

func run(phase string, n, count, workers, rate, offset int) {
	times := make([]int64, count)
	var sums [capacity]int64
	var cursor atomic.Int64
	start := time.Now()
	if phase == "load" {
		tag, err := db[0].PgConn().CopyFrom(ctx, &source{n: n}, "COPY customer FROM STDIN")
		check(err)
		if tag.RowsAffected() != int64(n) {
			panic("COPY")
		}
	} else {
		var wg sync.WaitGroup
		for w := range workers {
			wg.Go(func() {
				var sum int64
				for j := w; ; j += workers {
					i := j
					if rate > 0 {
						i = int(cursor.Add(1)) - 1
					}
					if i >= count {
						break
					}
					t := time.Now()
					if rate > 0 {
						t = start.Add(time.Duration(i) * time.Second / time.Duration(rate))
						for remaining := time.Until(t); remaining > 0; remaining = time.Until(t) {
							time.Sleep(remaining)
						}
					}
					sum += execute(w, phase, n, i+offset)
					times[i] = time.Since(t).Nanoseconds()
				}
				sums[w] = sum
			})
		}
		wg.Wait()
	}
	ns := time.Since(start).Nanoseconds()
	fmt.Println("DONE")
	var sum int64
	for w, c := range db[:workers] {
		sum += sums[w]
		_, err := c.Exec(ctx, "SELECT pg_stat_force_next_flush()")
		check(err)
	}
	sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
	var total, slow int64
	for _, v := range times {
		total += v
		if v >= 100000000 {
			slow++
		}
	}
	fmt.Println(ns, sum, times[(count*50-1)/100], times[(count*95-1)/100], times[(count*99-1)/100], total, times[count-1], slow)
}

func main() {
	raw, err := os.ReadFile("sql/operations.sql")
	check(err)
	for _, block := range strings.Split(string(raw), "-- ")[1:] {
		name, q, _ := strings.Cut(block, "\n")
		queries[name] = q
	}
	connect := func(begin, end int) {
		for w := begin; w < end; w++ {
			db[w], err = pgx.Connect(ctx, "postgres://bench@127.0.0.1:"+os.Args[1]+"/postgres?sslmode=disable&search_path=workload")
			check(err)
		}
	}
	connect(0, 4)
	defer func() {
		for _, conn := range db {
			if conn != nil {
				conn.Close(ctx)
			}
		}
	}()
	fmt.Println("READY")
	scanner := bufio.NewScanner(os.Stdin)
	for scanner.Scan() {
		var phase string
		if scanner.Text() == "expand" {
			connect(4, capacity)
			fmt.Println("READY")
			continue
		}
		var n, count, workers, rate, offset int
		_, err := fmt.Sscan(scanner.Text(), &phase, &n, &count, &workers, &rate, &offset)
		check(err)
		run(phase, n, count, workers, rate, offset)
	}
	check(scanner.Err())
}
