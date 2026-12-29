import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import org.postgresql.PGConnection;

public class Bench {
    static final int W = 64;
    static final String[] mix = {"profile","portfolio","profile","issue","profile",
                                 "portfolio","profile","transfer","profile","edit"};
    static final Map<String,String> sql = new LinkedHashMap<>();
    static final Connection[] db = new Connection[W];
    static final List<Map<String, PreparedStatement>> statements = new ArrayList<>();
    static final ThreadPoolExecutor pool = new ThreadPoolExecutor(4,W,0L,TimeUnit.SECONDS,new LinkedBlockingQueue<>());

    static void load(int n) throws Exception {
        var copy = db[0].unwrap(PGConnection.class).getCopyAPI().copyIn("COPY customer FROM STDIN");
        var b = new StringBuilder(131072);
        for (int i=1; i<=n; i++) {
            b.append(i).append('\t').append(i%100).append("\tCliente ").append(i)
             .append("\tc").append(i).append("@erp.test\tDOC").append(i)
             .append("\t5511").append(10000000+i).append("\tCidade ").append(i%300)
             .append(i%2==0?"\tSP":"\tSC").append("\t").append(10000000+i)
             .append("\tRua ").append(i%900).append('\t').append(i%500)
             .append("\tBR\t1985-05-").append(i%28+1).append("\t2025-03-").append(i%28+1)
             .append(i%7==0?"\tpending":"\tactive").append("\tS").append(i%13)
             .append(i%2==0?"\tt":"\tf").append("\tBRL\t").append(50000+i%800000)
             .append("\t10000000\t").append(i%10).append('\t').append(i%900).append(".25\t")
             .append(i%60).append("\tAC").append(i).append("\tP").append(i%4)
             .append('\t').append(i%95).append('\t').append(i%1200).append('\t').append(i*103L)
             .append("\t{\"channel\":").append(i%5).append("}\tCadastro sintético ")
             .append(i).append("\t0\t").append(i%7!=0).append('\n');
            if (i%256==0 || i==n) {
                byte[] bytes=b.toString().getBytes(StandardCharsets.UTF_8);
                copy.writeToCopy(bytes,0,bytes.length);
                b.setLength(0);
            }
        }
        if (copy.endCopy()!=n) throw new SQLException("COPY");
    }

    static long execute(int w,String phase,int n,int i) throws Exception {
        boolean mixed=phase.equals("mixed");
        String op=mixed?mix[i%10]:phase;
        long id=1+(2030+104729L*i)%n, key=i+1+(mixed?1000000:0);
        var p=statements.get(w).get(op);
        p.setLong(1,id);
        int expected=1;
        switch(op) {
            case "portfolio" -> {p.setLong(2,Math.min(id,n-2000)); expected=20;}
            case "report" -> {long lo=Math.min(id,n-999); p.setLong(1,lo); p.setLong(2,lo+999); expected=10;}
            case "issue" -> {p.setLong(2,key);p.setLong(3,id);p.setLong(4,id);}
            case "settle" -> p.setLong(1,key);
            case "transfer" -> {p.setLong(2,1+(id+96)%n);p.setLong(3,key);p.setLong(4,1+id%5000);expected=2;}
        }
        long sum=0;
        try(var r=p.executeQuery()) {
            while (r.next()) {
                long h=r.getLong(1);
                String s=r.getString(2);
                for(int j=0;j<s.length();j++) h=(h*31+s.charAt(j))&0x7fffffffL;
                sum+=h;
                expected--;
            }
        }
        if(expected!=0) throw new SQLException("cardinality "+op);
        return sum;
    }

    static void run(String phase,int n,int count,int workers,int rate,int offset) throws Exception {
        long[] times=new long[count];
        long checksum=0;
        var cursor=new java.util.concurrent.atomic.AtomicInteger();
        long start=System.nanoTime();
        if(phase.equals("load")) load(n);
        else {
            var jobs=new ArrayList<Future<Long>>();
            for(int worker=0;worker<workers;worker++) {
                int w=worker;
                jobs.add(pool.submit(()->{
                    long sum=0;
                    for(int j=w;;j+=workers) {
                        int i=rate>0?cursor.getAndIncrement():j;
                        if(i>=count) break;
                        long t=System.nanoTime();
                        if(rate>0) {
                            t=start+i*1_000_000_000L/rate;
                            long remaining;
                            while((remaining=t-System.nanoTime())>0)
                                java.util.concurrent.locks.LockSupport.parkNanos(remaining);
                        }
                        sum+=execute(w,phase,n,i+offset);
                        times[i]=System.nanoTime()-t;
                    }
                    return sum;
                }));
            }
            for(var job:jobs) checksum+=job.get();
        }
        long ns=System.nanoTime()-start;
        System.out.println("DONE");
        for(int w=0;w<workers;w++) try(var st=db[w].createStatement()) {st.execute("SELECT pg_stat_force_next_flush()");}
        Arrays.sort(times);
        System.out.printf("%d %d %d %d %d %d %d %d%n",ns,checksum,times[(count*50-1)/100],
                          times[(count*95-1)/100],times[(count*99-1)/100],Arrays.stream(times).sum(),times[count-1],
                          Arrays.stream(times).filter(v->v>=100_000_000L).count());
    }

    static void connect(String port,int max) throws SQLException {
            for(int w=statements.size();w<max;w++) {
                db[w]=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+
                    "/postgres?user=bench&sslmode=disable&prepareThreshold=1&currentSchema=workload");
                statements.add(new HashMap<>());
                for(var item:sql.entrySet()) statements.get(w).put(item.getKey(),db[w].prepareStatement(item.getValue()));
            }
    }

    public static void main(String[] args) throws Exception {
        for(String block:Files.readString(Path.of("sql/operations.sql")).split("-- ")) {
            if(block.isBlank()) continue;
            var pair=block.split("\n",2);
            sql.put(pair[0],pair[1].replaceAll("[$][0-9]+","?"));
        }
        try {
            connect(args[0],4);
            System.out.println("READY");
            var in=new BufferedReader(new InputStreamReader(System.in));
            for(String line;(line=in.readLine())!=null;) {
                var f=line.split(" ");
                if(f[0].equals("expand")) {
                    connect(args[0],W); pool.setCorePoolSize(W); pool.prestartAllCoreThreads();
                    System.out.println("READY");
                } else run(f[0],Integer.parseInt(f[1]),Integer.parseInt(f[2]),
                    Integer.parseInt(f[3]),Integer.parseInt(f[4]),Integer.parseInt(f[5]));
            }
        } finally {
            pool.shutdownNow();
            for(var c:db) if(c!=null)c.close();
        }
    }
}
