# Publicação interna no Google Apps Script

A versão para a Conta Azul usa o fluxo do Dora Watch com `clasp`, V8, acesso limitado ao domínio e execução pela conta responsável pela publicação. A URL está em `deployment.json`. O relatório está incorporado à aplicação. A cópia local `index.html` continua funcionando offline e não registra acessos.

## Primeira execução

1. Na conta da publicação, abra o [editor do projeto](https://script.google.com/d/191T6fj6Ga6Ehm3vegxE0w36bS069Xq--d9BirZ-zesaVdd3OVoLtDHWr/edit). Selecione `verificarConfiguracao_` em `code.gs` e clique em **Executar**. Revise as permissões para identificar o e-mail e acessar o Google Sheets. O escopo de planilhas é amplo. O código abre apenas a planilha indicada em `LOG_SHEET_ID`.
2. Confira a mensagem “Configuração verificada.” A função confere a identidade, o fuso e os títulos das colunas sem inserir uma visita.
3. Abra a URL terminada em `/exec` com uma conta corporativa e confira a nova linha na aba **Acessos** da planilha privada **Benchmark Java × Go — Log de acessos**. Para validar a identificação de visitantes, confira também uma abertura por outra conta do domínio. Mantenha a planilha privada.

## O que entra no log

Cada chamada autorizada de `doGet`, inclusive ao recarregar a página, acrescenta uma linha com data e hora de Brasília até os segundos e o e-mail da sessão ativa. O servidor ignora parâmetros de identificação na URL. Quem chega sem um e-mail válido do domínio não recebe o relatório. Filtros e navegação dentro do relatório não contam como visitas.

A gravação usa um bloqueio para serializar acessos concorrentes. Falhas de gravação aparecem em **Execuções** no Apps Script e permitem que o relatório continue disponível. O log pode ficar incompleto durante falhas ou esgotamento de cotas. A versão do Dora Watch consultada registrava interações do chat. O registro por abertura com e-mail é específico deste projeto.

## Atualizar sem mudar o endereço

Na raiz do projeto, com Node.js e `clasp` autenticado na conta responsável, execute os comandos abaixo. Se os resultados do teste mudarem, gere o relatório antes com `python3 scripts/report.py`.

```sh
node scripts/test_appsscript.mjs
node scripts/publish-appsscript.mjs
node scripts/publish-appsscript.mjs --push
(cd appsscript && clasp list-deployments)
```

O comando sem `--push` só monta o HTML. O envio substitui o código remoto e atualiza a implantação de `deployment.json`. Confira antes se há alterações feitas diretamente no editor. Depois da publicação, valide o relatório e o log na URL principal. Mantenha os identificadores internos e os registros de visitantes fora dos pacotes para avaliação independente.
