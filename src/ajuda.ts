import { planos, precoDe } from './contas/planos.ts';
import { selos } from './historias/confianca.ts';
import { marca } from './marca.ts';
import { recursoDe } from './oauth/servidor.ts';

export interface PaginaDeAjuda {
  chave: string;
  titulo: string;
  resumo: string;
  grupo: 'Começar' | 'Conectar' | 'Usar' | 'Dúvidas';
  corpo: string;
}

export const PEDIDO_DO_FILTRO = `Olhe os meus projetos e o que você sabe do meu trabalho e monte duas listas curtas. Uma com temas, ferramentas e empresas que me interessam. Outra com assuntos que para mim são ruído. Use nomes exatos, inclua a forma em inglês quando for diferente e não inclua nome de cliente. Me mostre e, se eu aprovar, salve com guardar_interesses do ${marca.nome}.`;

export interface FerramentaDescrita {
  nome: string;
  faz: string;
  custo: string;
}
export const ferramentas: readonly FerramentaDescrita[] = [
  { nome: 'comecar', faz: 'Apresenta o serviço, mostra seu plano e sugere o que pedir.', custo: 'Não gasta' },
  { nome: 'ler_edicao', faz: 'Traz a edição inteira de uma vez, com data, selo e links. Sem data, traz a mais recente.', custo: 'Não gasta' },
  { nome: 'ultimas', faz: 'Traz o que entrou depois da última edição, ou desde quando você disser.', custo: 'Não gasta' },
  { nome: 'pesquisar_assunto', faz: 'Procura no acervo por tema, empresa, produto ou pessoa, com período.', custo: '1 consulta quando encontra' },
  { nome: 'linha_do_tempo', faz: 'Mostra o histórico de um assunto em ordem de data.', custo: 'Não gasta' },
  { nome: 'meus_vigias', faz: 'Traz o que seus vigias acharam e você ainda não viu.', custo: 'Não gasta' },
  { nome: 'para_mim', faz: 'Traz só o que toca nos seus interesses, sem o que você marcou como ruído.', custo: 'Não gasta' },
  { nome: 'guardar_interesses', faz: 'Salva na sua conta o que interessa e o que é ruído, para filtrar e destacar.', custo: 'Não gasta' },
  { nome: 'avaliar_noticia', faz: 'Dá de 1 a 5 estrelas a uma notícia e guarda seu comentário. É como o sistema aprende o seu gosto.', custo: 'Não gasta' },
  { nome: 'minha_memoria', faz: 'Mostra o que já foi aprendido sobre você: do que quer mais, do que quer menos e o que anotou.', custo: 'Não gasta' },
  { nome: 'guardar_preferencia', faz: 'Anota algo que vale sempre, como "prefiro guia prático", e muda o que aparece para você.', custo: 'Não gasta' },
  { nome: 'esquecer_preferencia', faz: 'Apaga uma anotação sua.', custo: 'Não gasta' },
  { nome: 'salvar_noticia', faz: 'Guarda uma notícia para ler depois, marca como lida ou tira da lista.', custo: 'Não gasta' },
  { nome: 'minhas_salvas', faz: 'Mostra as notícias que você salvou.', custo: 'Não gasta' },
  { nome: 'adicionar_fonte', faz: 'Soma sites, blogs, canais e projetos às suas fontes. Aceita vários endereços e procura o feed sozinha.', custo: 'Não gasta' },
  { nome: 'minhas_fontes', faz: 'Lista as fontes que você somou e diz se alguma está falhando.', custo: 'Não gasta' },
  { nome: 'remover_fonte', faz: 'Tira uma fonte sua, com o que ela trouxe.', custo: 'Não gasta' },
  { nome: 'repositorios', faz: 'Lista os repositórios de IA de código aberto escolhidos pela equipe: o que é, para quem, do que precisa e o cuidado.', custo: 'Não gasta' },
  { nome: 'conferir_conexao', faz: 'Confirma que a ligação funciona e registra o horário no portal.', custo: 'Não gasta' },
  { nome: 'falar_com_a_equipe', faz: 'Manda uma mensagem sua, depois que você aprovar o texto.', custo: 'Não gasta' },
  { nome: 'cancelar_assinatura', faz: 'Devolve o link para você confirmar o cancelamento no portal.', custo: 'Não gasta' },
  { nome: 'ajuda', faz: 'Explica um assunto desta ajuda.', custo: 'Não gasta' },
];

/** Só aparecem para quem administra, no painel e no assistente dessa pessoa. */
export const ferramentasDeQuemAdministra: readonly FerramentaDescrita[] = [
  { nome: 'adicionar_repositorio', faz: 'Põe um repositório do GitHub na lista. O sistema lê o README e escreve a ficha em português.', custo: 'Não gasta' },
  { nome: 'remover_repositorio', faz: 'Tira um repositório da lista.', custo: 'Não gasta' },
];

export function paginasDeAjuda(base: URL): PaginaDeAjuda[] {
  const mcp = recursoDe(base);
  const p = marca.nome;
  const listaDePlanos = Object.values(planos)
    .map((x) => `| ${x.nome} | ${x.consultas} | ${x.fontes || 'não tem'} | ${x.vigias || 'não tem'} | ${precoDe(x)}${x.centavos ? ' por mês' : ''} |`)
    .join('\n');
  return [
    {
      chave: 'comecar',
      titulo: 'Primeiros passos',
      resumo: 'Da conta criada até a primeira pergunta.',
      grupo: 'Começar',
      corpo: `
O ${p} lê mais de 90 fontes de inteligência artificial o dia todo, junta as notícias repetidas e publica duas edições por dia, às 7h e às 18h de Brasília. Você lê aqui ou pergunta no assistente que já usa.

## 1. Crie a conta
Use e-mail e senha. Se você recebeu um convite, abra o link dele primeiro.

## 2. Leia a edição
Em **Hoje** fica a edição mais recente. Em **Agora** fica o que entrou depois dela.

## 3. Ligue seu assistente
Copie o endereço abaixo e siga o guia do [Claude](/ajuda/claude), do [ChatGPT](/ajuda/chatgpt), do [Gemini](/ajuda/gemini) ou de [outro programa](/ajuda/outros).

\`\`\`
${mcp}
\`\`\`

## 4. Conte o que interessa a você
Cole este pedido no assistente, uma vez só:

> ${PEDIDO_DO_FILTRO}

Depois disso, a aba [Para mim](/para-mim) mostra só o que interessa, e as edições marcam o que toca na sua lista. [Como o filtro funciona](/ajuda/filtro).`,
    },
    {
      chave: 'selos',
      titulo: 'Quanto dá para confiar',
      resumo: 'O que cada selo quer dizer e como ele é calculado.',
      grupo: 'Começar',
      corpo: `
Toda notícia leva um selo. Ele não diz se a notícia é verdadeira. Diz **quem está contando**, para você decidir quanto peso dar.

| Selo | Quando aparece |
| --- | --- |
| ${selos.direta.nome} | Quem fez publicou no próprio endereço: o anúncio da empresa, a nota da versão, o artigo dos autores. |
| ${selos.varias.nome} | Duas redações diferentes ou mais deram a mesma notícia. |
| ${selos.uma.nome} | Só uma fonte fala disso até agora. |

## A conta é uma regra, não uma opinião
O selo sai do tipo e da quantidade de fontes. A inteligência artificial que escreve o resumo não escolhe o selo. Comentário e agregador não contam como confirmação, e a mesma redação contada duas vezes vale uma.

## Quando o selo muda
Se uma notícia de uma fonte só ganha confirmação, ela pode voltar na edição seguinte marcada como **atualização**. A edição antiga fica como foi publicada.

## De onde vem a imagem
É a que o veículo publicou com a notícia, no feed ou como capa da página, reduzida e guardada aqui. A página da notícia diz de qual veículo ela veio. O Preamar só abre a página de um site para buscar a capa quando o site permite leitura automática.

## De onde vem o texto
O resumo é escrito por inteligência artificial a partir do que as fontes publicaram, e pode errar. O que não entra na edição ganha um resumo curto, traduzido quando é preciso, alguns minutos depois de chegar. O link da fonte está sempre ali. Antes de decidir algo importante, abra o original.`,
    },
    {
      chave: 'claude',
      titulo: 'Claude',
      resumo: 'No site, no computador, no celular e no Claude Code.',
      grupo: 'Conectar',
      corpo: `
## No Claude (site e aplicativo)
1. Abra [claude.ai/customize/connectors](https://claude.ai/customize/connectors).
2. Escolha **Add** e depois **Add custom connector**.
3. Cole o endereço abaixo e continue. O Claude reconhece sozinho a forma de entrar.

\`\`\`
${mcp}
\`\`\`

4. Clique em **Add** e depois em **Connect**. Entre no ${p} e autorize.
5. Numa conversa, abra o botão **+** e confira se o ${p} está ligado.

No plano gratuito do Claude cabe um conector personalizado. Em conta de empresa, quem adiciona é a pessoa que administra.

## No Claude Code
\`\`\`
claude mcp add --transport http ${marca.chave} ${mcp}
\`\`\`
Depois abra o Claude Code, digite \`/mcp\`, escolha **${marca.chave}** e autorize no navegador.

## Teste
> Use o ${p} e me diga as três notícias de IA mais importantes de hoje, com fonte.`,
    },
    {
      chave: 'chatgpt',
      titulo: 'ChatGPT',
      resumo: 'Como plugin com servidor próprio.',
      grupo: 'Conectar',
      corpo: `
1. No ChatGPT, abra **Plugins** e clique no botão de adicionar.
2. Escolha **Add custom MCP server** (adicionar servidor MCP personalizado).
3. Em nome, escreva ${p}. No endereço, cole:

\`\`\`
${mcp}
\`\`\`

4. Escolha **OAuth**, leia o aviso e continue.
5. Entre no ${p} e autorize.

Se a opção não aparecer, seu plano ou a administração da sua conta pode não liberar servidores próprios. Em algumas contas o caminho ainda é **Settings**, **Apps**, **Advanced settings**, **Developer mode**.

## Teste
> Use o ${p} para ler a edição de hoje e separe o que veio direto da fonte do que ainda é uma fonte só.`,
    },
    {
      chave: 'gemini',
      titulo: 'Gemini',
      resumo: 'Como conector personalizado.',
      grupo: 'Conectar',
      corpo: `
1. No Gemini, abra a personalização e entre em **Connectors**.
2. Escolha adicionar um conector **Custom**.
3. Cole o endereço e avance:

\`\`\`
${mcp}
\`\`\`

4. Aceite o aviso, conecte, entre no ${p} e autorize. O pedido pode aparecer com o nome Google.
5. Salve o conector.

## Teste
> Pergunte ao ${p} o que entrou depois da última edição.`,
    },
    {
      chave: 'outros',
      titulo: 'Cursor, n8n e outros',
      resumo: 'Qualquer programa que fale MCP, com login ou com chave.',
      grupo: 'Conectar',
      corpo: `
## Programas com login
Procure a opção de servidor MCP remoto e informe o endereço. O programa abre o navegador para você autorizar.

\`\`\`
${mcp}
\`\`\`

No Cursor, o arquivo \`.cursor/mcp.json\` fica assim:

\`\`\`
{ "mcpServers": { "${marca.chave}": { "url": "${mcp}" } } }
\`\`\`

## Programas sem login
Para o n8n, um script ou um agente seu, crie uma chave em [Conexões](/conexoes) e mande no cabeçalho:

\`\`\`
Authorization: Bearer SUA_CHAVE
\`\`\`

A chave aparece uma vez só. Guarde em local seguro e crie uma para cada programa, assim dá para cortar uma sem derrubar as outras.`,
    },
    {
      chave: 'ferramentas',
      titulo: 'Ferramentas do assistente',
      resumo: 'O que cada uma faz e quando gasta consulta.',
      grupo: 'Usar',
      corpo: `
Você não precisa decorar os nomes. Peça com suas palavras e o assistente escolhe. Citar o nome ajuda quando ele hesita.

| Ferramenta | O que faz | Consulta |
| --- | --- | --- |
${ferramentas.map((f) => `| \`${f.nome}\` | ${f.faz} | ${f.custo} |`).join('\n')}`,
    },
    {
      chave: 'pedidos',
      titulo: 'Pedidos que funcionam',
      resumo: 'Exemplos para copiar e adaptar.',
      grupo: 'Usar',
      corpo: `
## Para começar o dia
> Leia a edição de hoje do ${p}. Comece pelo que afeta meus projetos e diga o que eu faria diferente por causa disso.

> Me dê a edição da manhã em cinco linhas, cada uma com o link da fonte.

## Para ler menos
> Use o ${p} e me diga só o que toca nos meus interesses. Comece pelo que eu deveria testar.

> Salve no ${p} as duas notícias mais importantes para eu ler depois.

## Para ele aprender
> Me mostre cinco notícias de hoje no ${p}, uma por vez. Eu digo o que achei e você registra a nota e o comentário.

> O que o ${p} já sabe do meu gosto? Diga o que você mudaria no meu filtro.

## Para conferir
> Na edição de hoje, quais notícias têm uma fonte só? O que falta para confirmar cada uma?

## Para ficar em dia
> O que entrou no ${p} desde a última vez que eu olhei?

> Monte a linha do tempo do Gemini no ${p} e marque o que mudou de preço.

## Para investigar
> Pesquise no ${p} o que saiu sobre transcrição de áudio no último mês. Quero data, fonte e o que ainda não dá para afirmar.

> Pesquise no ${p}: regulação de IA no Brasil desde novembro.

## Dicas
- Uma pergunta com várias partes gasta uma consulta só.
- Diga o período. "Desde junho" e "entre 1 e 5 de dezembro" funcionam.
- Use o nome exato do produto quando souber.`,
    },
    {
      chave: 'filtro',
      titulo: 'Ler só o que interessa',
      resumo: 'O filtro, o prompt pronto e as notícias salvas.',
      grupo: 'Usar',
      corpo: `
## O filtro
Em [Para mim](/para-mim) você escreve duas listas: o que **interessa** e o que é **ruído**. Separe os termos por vírgula. Cada um vale como expressão exata, como \`Claude Code\` ou \`nota fiscal\`.

- Entra a notícia que tem um interesse no título ou no resumo.
- Se o nome só aparece de passagem no texto, ela entra quando cita dois interesses diferentes.
- O ruído vence o interesse comum: se o termo está no título ou no resumo, a notícia sai.
- Um asterisco marca prioridade, como \`*Claude Code\`. Ela vem primeiro e o ruído não esconde.
- Das [suas fontes](/fontes) só entra o que toca na lista. O resto delas continua na edição.
- Várias versões do mesmo programa viram uma linha só, e cada fonte ocupa no máximo três lugares.
- Até três notícias muito grandes aparecem à parte, mesmo fora da sua lista.
- As [suas notas](/ajuda/memoria) mudam a ordem, trazem o que parece com o que você gosta e escondem o que parece com o que você não gosta.

O fim da página mostra o que foi escondido e por qual termo. Assim dá para ver quando um termo está tirando demais.

Muitos títulos chegam em inglês. Vale incluir as duas formas: \`modelos abertos, open-weight\`.

## O prompt pronto
Em [Gerar prompt](/para-mim/prompt) o ${p} monta um pedido com as notícias do seu filtro dentro. Copie e cole em qualquer assistente, mesmo sem conexão. Dá para pedir um resumo, o que muda no seu trabalho, o que vale testar ou ideias de conteúdo.

Com o assistente conectado, é mais curto: peça o que interessa a você, ou use o comando **meu_resumo** se o programa mostrar os comandos do ${p}.

## Salvar para ler depois
Toda notícia tem o botão **Salvar**. Ela vai para [Salvas](/salvas) e fica lá até você marcar como lida ou tirar. No assistente, diga "salva essa para eu ler depois".`,
    },
    {
      chave: 'memoria',
      titulo: 'Como ele aprende com você',
      resumo: 'Estrelas, comentários, anotações e o que muda com isso.',
      grupo: 'Usar',
      corpo: `
Cada conta tem a própria memória. A nota que você dá não muda nada para outra pessoa, e a das outras não muda nada para você.

## As estrelas
Toda notícia tem cinco estrelas. Um toque já vale:

| Nota | Quer dizer |
| --- | --- |
| 1 | Não quero ver isso |
| 2 | Pouco interessante |
| 3 | Tanto faz |
| 4 | Gostei |
| 5 | Quero mais disso |

Logo depois aparece o que aquela nota ensinou, como "vou mostrar menos: empresas e dinheiro". Se não for isso, marque **o que pesou**: o assunto, o tipo de notícia ou a fonte. **Já sabia** serve para a notícia repetida, e quase não mexe no seu gosto.

## O comentário
Na página da notícia cabe um comentário, só seu. Se ele cita o assunto, o tipo ou a fonte, isso conta mais na próxima vez.

## O que o sistema olha
Cada notícia tem assuntos, um tipo, uma fonte e as palavras do título. Tipo é o jeito dela: lançamento, nova versão, guia prático, teste, estudo, dinheiro, leis, segurança, caso de cliente ou opinião. Suas notas dizem quais dessas coisas pesam para você, e quanto.

Salvar e abrir uma notícia também contam, mas bem menos do que uma nota. Nota antiga vale cada vez menos, porque gosto muda.

## O que muda
- Em [Para mim](/para-mim), a ordem passa a seguir a nota que você daria. Notícia fora da sua lista pode entrar, se combinar com o que você avaliou bem.
- O que parece com o que você avaliou mal sai, e aparece no fim da página com o motivo. Prioridade, com asterisco, só some se você mesmo der nota baixa.
- Em todo lugar, a notícia mostra a nota esperada, como **4,3 para você**.
- O [prompt pronto](/para-mim/prompt) leva junto o que já se sabe do seu gosto.

## Anotações
Em [Memória](/memoria) você escreve do seu jeito: "quero mais guia prático de n8n e menos notícia de investimento". O ${p} mostra o que entendeu. Com o assistente conectado, basta dizer, e ele anota depois que você aprovar.

## Corrigir e apagar
A [Memória](/memoria) mostra cada conclusão, com a nota média e em quantas notícias. Clique em **Não é isso** para uma delas parar de contar, ou em **Esquecer tudo** para recomeçar.`,
    },
    {
      chave: 'consultas',
      titulo: 'Consultas e planos',
      resumo: 'O que conta, o que não conta e quanto vem em cada plano.',
      grupo: 'Usar',
      corpo: `
Ler as edições, as últimas e as linhas do tempo não gasta nada, em nenhum plano. Só a pesquisa livre conta.

## Gasta uma consulta
Uma pesquisa que encontrou notícias sobre o que você perguntou.

## Não gasta
- Pesquisa que não encontrou.
- A mesma pergunta de novo, no mesmo mês de assinatura.
- As páginas seguintes de um resultado.

## Planos
| Plano | Consultas por mês | Fontes suas | Vigias | Preço |
| --- | --- | --- | --- | --- |
${listaDePlanos}

As consultas renovam na data da sua assinatura e não acumulam. Trocar de plano vale na hora e começa um mês novo.`,
    },
    {
      chave: 'fontes-e-vigias',
      titulo: 'Suas fontes e seus vigias',
      resumo: 'Como acompanhar o seu ramo e um tema sem precisar perguntar.',
      grupo: 'Usar',
      corpo: `
## Fontes suas
Em [Fontes](/fontes), cole o endereço de um site, blog, canal do YouTube ou projeto do GitHub. O ${p} procura o feed e passa a ler junto com as outras. O que vem das suas fontes só aparece para você. O texto passa pela inteligência artificial, que traduz, resume e dá a seção, sem dizer de quem é.

Com o assistente conectado, mande os links de uma vez: "some estes sites às minhas fontes do ${p}".

Nem todo site publica um feed. Se o ${p} não achar, tente o endereço da página de notícias do site.

## Vigias
Em [Vigias](/vigias), escolha um nome e os termos. A cada coleta, toda notícia nova que cita um dos termos entra na lista do vigia. Ele já começa com o que saiu nos últimos sete dias.

Separe os termos por vírgula. Cada um vale como expressão inteira: \`nota fiscal, NF-e, Receita Federal\`.`,
    },
    {
      chave: 'nao-achou',
      titulo: 'Quando não encontra',
      resumo: 'O que tentar e como avisar que faltou algo.',
      grupo: 'Dúvidas',
      corpo: `
Se o ${p} não encontra, ele diz que não encontrou e não gasta consulta. Ele não inventa resposta.

## Tente assim
- Troque o termo geral pelo nome: "Claude Code" em vez de "programa de código".
- Tire o período ou abra mais.
- Pergunte uma coisa de cada vez.

## Avise a gente
Peça ao assistente para usar \`falar_com_a_equipe\` e contar o que você esperava achar, ou escreva em [Suporte](/suporte). Isso mostra qual fonte está faltando.`,
    },
    {
      chave: 'perguntas',
      titulo: 'Perguntas comuns',
      resumo: 'Conta, privacidade e limites.',
      grupo: 'Dúvidas',
      corpo: `
## Por que não perguntar direto ao assistente?
Pode, e às vezes basta. A diferença é que aqui a resposta sai de um acervo com data, fonte e selo, já sem repetição, e você consegue conferir cada item.

## Preciso entender de tecnologia?
Não. Se você conversa com um assistente, consegue usar. Peça para ele explicar no contexto do seu trabalho.

## Meu assistente manda minhas conversas para vocês?
Não. O ${p} recebe só o que o assistente escreve no pedido, como a pergunta da pesquisa. Evite pôr dado pessoal ou nome de cliente nela.

## Por quanto tempo guardam minhas perguntas?
O texto da pergunta fica 30 dias, para melhorar a busca, e depois é apagado. Fica só o registro de que houve uma consulta.

## Como desligo um assistente?
Em [Conexões](/conexoes), clique em **Desligar**. O acesso dele acaba na hora.

## Como cancelo?
Em [Conta](/conta), escolha **Cancelar assinatura**. Você usa até o fim do mês que já começou e depois passa para o plano ${planos.praia.nome}.

## Como apago minha conta?
Em [Conta](/conta), no fim da página. Apaga na hora e não tem volta. Antes, dá para baixar uma cópia dos seus dados.`,
    },
  ];
}
