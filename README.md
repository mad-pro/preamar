# Preamar

Notícias de inteligência artificial em duas edições por dia, às 7h e às 18h de Brasília, com data, link e um selo que diz quem está contando. Dá para ler no navegador ou perguntar dentro do Claude, do ChatGPT, do Gemini e de outros assistentes, por MCP.

## Rodar

Precisa do Node 22.18 ou mais novo.

```
npm install
cp .env.example .env
npm run dev
```

Abra http://localhost:4070. A primeira conta criada administra o sistema. A primeira leitura das fontes leva alguns segundos e já publica a edição da vez.

## Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | sobe e reinicia a cada mudança |
| `npm start` | sobe para valer |
| `npm run verificar` | confere tipos, testes e todas as telas no navegador |
| `npm run cli` | lista os comandos de manutenção |

O teste de telas usa o Chromium do Playwright. Se ele não existir no computador: `npx playwright install chromium-headless-shell`.

## Como funciona

1. **Coleta** (`src/coleta`): lê as fontes de `catalogo.ts` a cada 30 minutos. Só guarda título, trecho curto, data e link.
2. **Histórias** (`src/historias`): junta a mesma notícia de várias fontes, calcula o selo e a nota por regra.
3. **Redação** (`src/redacao`): escreve o resumo da edição em português. Todo o resto passa em lotes e ganha tradução, seção e tipo. Também diz quando duas notícias parecidas são a mesma. É opcional.
4. **Edições** (`src/edicoes`): escolhe até 20 notícias e publica. Edição publicada não muda.
5. **Gosto de cada pessoa** (`src/interesses`): filtro, notas, anotações e notícias salvas. `facetas.ts` diz o que há em cada notícia (assunto, tipo, fonte, palavras) e `aprender.ts` descobre quanto cada coisa pesa para aquela pessoa. É uma conta simples e explicável, por conta, sem banco à parte e sem mandar nada para fora.
6. **Repositórios** (`src/repositorios`): lista de projetos de código aberto escolhida por quem administra. O redator lê o README e escreve a ficha. Os dados vêm do GitHub uma vez por dia.
7. **Busca** (`src/busca`): procura no acervo e acerta a consulta. Só gasta quando encontra.
8. **Assistentes** (`src/oauth`, `src/mcp`): login OAuth 2.1 e 22 ferramentas MCP. Quem administra tem mais duas, para a lista de repositórios, e pode somar fonte para todo mundo.

Imagens: a do feed ou, quando o `robots.txt` do site permite, a capa da página (`og:image`), reduzidas para 640 × 360 em WebP e guardadas em `dados/miniaturas.db`, um arquivo à parte que pode ser apagado sem perder nada além delas. `MINIATURAS=desligadas` desliga tudo.

Tudo em um processo, com um banco SQLite em `dados/`. Backup é copiar esse arquivo com o servidor parado, ou `sqlite3 dados/preamar.db ".backup copia.db"` com ele ligado.

## Resumos em português

Sem chave, as notícias saem com o começo do texto original. Há dois jeitos de ter resumo:

- **Com chave da API:** preencha `MIMO_API_KEY` (modelo padrão `mimo-v2.6-pro`) ou `ANTHROPIC_API_KEY` (`claude-opus-5-5`). `MODELO_REDACAO` troca o modelo. São até 40 notícias por edição. No MiMo use a chave de uso avulso, `sk-`. As regras do Token Plan (`tp-`) proíbem uso em servidor, e a Xiaomi pode bloquear a chave: ela só é aceita com `MIMO_URL` preenchida, por conta e risco de quem usa. Para conferir a chave sem gravar nada: `npm run cli -- redacao testar`.
- **Sem chave:** `npm run -s cli -- redacao 30 > pendentes.json` mostra as notícias sem resumo e as instruções. Peça a um assistente de código para escrever, depois use `npm run cli -- redacao gravar resumos.json` e `npm run cli -- republicar`.

## Publicar

O `Dockerfile` serve para o EasyPanel ou qualquer servidor com Docker.

- Porta do serviço: 4070. Monte um volume em `/dados`. Sem ele, o banco some a cada atualização.
- `URL_BASE` com o endereço https final. Claude, ChatGPT e Gemini na web só conectam por https.
- `CADASTRO=convite` e `PAGAMENTO=desligado`. O modo `teste` dá o plano maior de graça a quem clicar.
- A primeira conta, que administra, é criada pelo link que aparece no log na primeira subida. Ele muda a cada reinício até ser usado.
- Rode uma cópia só do contêiner. A agenda e os limites de tentativa ficam no processo.

## O que falta antes de abrir ao público

- Cobrança de verdade. Hoje só existe o modo de teste. A troca de plano está em `src/contas/assinaturas.ts`.
- Revisão dos textos de termos, privacidade e reembolso por quem entende.
- Preços e limites de `src/contas/planos.ts`, que são ponto de partida.

## Licenças

As letras Schibsted Grotesk e B612 Mono usam a SIL Open Font License, com a cópia em `public/fontes`.
