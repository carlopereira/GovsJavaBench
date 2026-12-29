# Java × Go | Custo unitário e desempenho de ERP e banking

[Abra o relatório interativo](index.html) diretamente no navegador. A página começa pelas conclusões e custos, passa por capacidade, operações, uso de recursos e ambiente, e termina com dez perguntas sobre migração. Os dados estão incorporados no HTML. A conexão à internet só é necessária para abrir as fontes externas ou reinstalar as dependências.

## Conclusão para a decisão

**A diferença de custo variou conforme a demanda e as reservas de CPU.** Com 1 milhão de cadastros, pico de 10 mil operações por segundo e média de 5 mil, o modelo estimou US$ 0,01583 por milhão em Java e US$ 0,01772 em Go, ou 11,9% a mais para Go sobre a base de Java. O diferencial simulado é de aproximadamente US$ 1,89 por bilhão de operações. A 55 mil op/s de pico, as reservas na triagem empataram. As medições são locais, realizadas em 29/12/2026 em um Apple M3 Pro. O custo depende do volume, das faixas de reserva, dos componentes incluídos e do rendimento real na nuvem.

|Base de 1 milhão de clientes|Java|Go|
|---|---:|---:|
|Vazão mista de referência, 4 sessões|44.350 op/s|42.037 op/s|
|Pico mediano de RSS nessa fase|129,0 MiB|21,1 MiB|
|Maior vazão mediana com sessões fechadas|69.863 op/s|73.960 op/s|
|Sessões nesse ponto|32|32|
|Maior taxa programada aprovada na triagem|70.000 op/s|55.000 op/s|
|Pior p99 na triagem de 70 mil op/s|48,45 ms|198,29 ms|
|Rodadas aprovadas a 70 mil op/s|4 de 4|3 de 4|

Go teve a maior vazão com 32 sessões em malha fechada. Ali uma sessão espera a resposta antes de enviar a próxima operação. Na malha aberta, o relógio segue avançando e a latência inclui a fila. Em uma das quatro rodadas a 70 mil op/s o Go deixou de acompanhar a demanda e passou de 100 ms no p99. A aprovação exige quatro rodadas abaixo desse limite e pelo menos 99% da vazão programada em cada uma. A triagem dura 8 s a 10 mil op/s e 2 s por degrau superior. Os resultados descrevem apenas os pontos testados.

A 55 mil op/s, as quatro janelas de 30 s com 1 milhão de clientes passaram. O pior p99 das duas rodadas de Java foi 23,53 ms e o de Go foi 22,23 ms. A ordem foi Java, Go, Go, Java. O reteste completo validou 21.772.800 operações de negócio em 20 execuções, excluindo a criação dos cadastros e os aquecimentos. O hardware operou na bateria. Esta é uma verificação curta de estabilidade local e não um ensaio de produção prolongado.

## Por que memória menor não garantiu custo menor

No cenário de 10 mil op/s, cada operação consumiu medianas de 27,95 µs de CPU no processo Java e 40,03 µs no Go. Aplicando ocupação alvo de 70% e equivalência hipotética de um núcleo local para uma vCPU, a necessidade é de aproximadamente 0,399 e 0,572 vCPU, respectivamente. Essa diferença atravessa uma fronteira de cobrança. O modelo usa 0,5 vCPU e 1 GiB para Java e 1 vCPU e 2 GiB para Go. A faixa mínima de memória é determinada pela CPU em ambos os casos. A proporção é sensível a pequenas mudanças nas premissas.

- Fargate Linux ARM64 em São Paulo cobra US$ 0,05570/vCPU-h e US$ 0,00612/GB-h no catálogo utilizado. As tarefas projetadas custam US$ 0,03397/h e US$ 0,06794/h.
- RDS PostgreSQL db.m7g.large Single-AZ com 100 GB gp3 é a reserva comum por CPU neste cenário. A parcela equivale a US$ 0,221 + 100 × 0,219 / 730 = US$ 0,251 por hora. O armazenamento é integral e as horas servem para converter a tarifa em custo unitário.
- A média de 5.000 op/s representa 18 milhões de operações por hora. Em Java, (0,03397 + 0,251) / 18 = US$ 0,0158317 por milhão. Em Go, (0,06794 + 0,251) / 18 = US$ 0,0177189. O cálculo percentual toma Java como base. O banco representa 88,1% do custo de Java e 78,7% do custo de Go.

O cálculo não verifica se a tarefa reservada atende ao mesmo p99, nem se o RDS comporta a carga de armazenamento. O Mac usa núcleos heterogêneos e o tempo do gerador de carga entra no consumo. A projeção não inclui alta disponibilidade, HTTP, autenticação, rede, NAT, backups extras, IOPS adicionais, suporte, custos de equipe, impostos ou descontos. Para aprovar uma migração, repita o ensaio em tarefas com os limites efetivamente aplicados na AWS e compare o custo faturado sob SLA idêntico. Uma razão isolada de RSS ou de vazão não determina uma porcentagem de economia.

## Evidências e reprodução

- [PRD](docs/PRD.md), [plano](docs/PLANO.md), [modelo de custo](docs/CUSTO.md), [contrato](docs/CONTRATO.md) e [prompt independente](docs/PROMPT.md). O pacote protocolo-independente.zip contém apenas esses documentos e o SQL.
- [Java](java/Bench.java), [Go](go/main.go), [esquema](sql/schema.sql), [consultas](sql/operations.sql), [orquestrador](scripts/run.py), [confirmação](scripts/confirm.py) e [calculadora](scripts/cost.js).
- [Triagem](results/retest.json), [confirmação e operações isoladas](results/confirmation.json), [352 medições em CSV](results/observations.csv), [custos e sensibilidade](results/costs.csv), [teste reduzido](results/control-v2.json) e [preços e SKUs](results/aws.json). Os JSONs guardam estatísticas por fase, sem a lista completa das latências individuais.
- No CSV, base identifica o ensaio de referência, sessions a concorrência crescente, offered a demanda programada, isolated as operações a 10 mil/s e confirmation os 30 segundos. O sinal de go_vs_java_pct é positivo quando Go custa mais. Linhas sem estimativa indicam falha de critério ou falta de reserva compatível. A tela também restringe picos ao último degrau aprovado sem saltar taxas. Contadores de I/O físico incluem outros processos. CPU de PostgreSQL agrega os processos do cluster. A amostra de RSS exclui o banco.

### Executar novamente

Use macOS Apple Silicon em máquina individual, um diretório sem espaços, Python 3.9 a 3.13, ferramentas de linha de comando do macOS e ao menos 8 GiB livres. A primeira instalação precisa de internet. O PostgreSQL local usa autenticação trust no loopback e socket privado. Durante o ensaio não reutilize o diretório de banco para outros trabalhos. O orquestrador valida o diretório e recria o esquema workload no cluster local do projeto, sem receber URL de banco externo. Os executáveis ficam em .local. Evite outras cargas pesadas.

```sh
scripts/setup.sh
.local/env/bin/python scripts/run.py --smoke --output results/controle-novo.json
.local/env/bin/python scripts/run.py --output results/replica.json
.local/env/bin/python scripts/confirm.py --study results/replica.json --output results/replica-longa.json
python3 scripts/report.py results/replica.json results/replica-longa.json
node scripts/unit_costs.js results/replica.json results/replica-longa.json
```

Cada execução pede caminhos novos para os JSONs. Os dois últimos comandos substituem a página e os CSVs, preservando os JSONs. Para restaurar a versão entregue, execute `python3 scripts/report.py` e `node scripts/unit_costs.js`. O gerador confere integridade dos fontes, ordem, assinaturas, cardinalidade, métricas, saldos e chaves. Testes opcionais com Node e Google Chrome usam `node scripts/test_cost.js`, `.local/env/bin/python -m pip install playwright` e `.local/env/bin/python scripts/test_page.py`.

O script de instalação baixa [Azul Zulu OpenJDK 27.0.1.1+4](https://api.azul.com/metadata/v1/zulu/packages/b50fcc0d-6017-4d3b-9769-eef0b81aff5e), [Go 1.27.5](https://go.dev/dl/), [PostgreSQL 17.12 para ARM64](https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-darwin-arm64v8/17.12.0/), [pgJDBC 42.7.15](https://repo.maven.apache.org/maven2/org/postgresql/postgresql/42.7.15/) e [pgx v5.14.1](https://pkg.go.dev/github.com/jackc/pgx/v5@v5.14.1). Nenhuma aplicação usa framework web ou ORM.

Foram usados os [preços do Fargate](https://aws.amazon.com/fargate/pricing/), as [faixas permitidas de CPU e memória](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html), o [RDS PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/) e os catálogos regionais vinculados nos SKUs. Para atualizar os valores em uma cópia sem catálogos locais, rode `python3 scripts/prices.py`, confira os SKUs e gere a página e as planilhas de custo novamente.

## Como interpretar a comparação complementar

Para distinguir variação real de arredondamento de tarifas, a tela exibe cada par, os cenários de conversão de CPU e o custo da aplicação separado do banco. “Go em relação a Java” é (custo Go / custo Java − 1) × 100. A comparação na direção oposta exige inverter a fração. Se Go custa 11,9% a mais, Java custa aproximadamente 10,7% a menos que Go. Na simulação de 55 mil op/s as duas tarefas se encaixam na mesma reserva e a diferença desaparece.

O estudo inicial fica preservado em runs.json e runs.csv. Esses dois arquivos históricos não alimentam o painel atualizado. O reteste repete todas as funções no mesmo hardware com instrumentação adicional. Não se deve escolher a rodada mais favorável de cada versão. O impulso para uma decisão de arquitetura deve vir de uma vantagem repetível no perfil real de produção.
