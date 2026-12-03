// docs/api/openapi.js — especificação OpenAPI 3.0 da API usada pelo WaveType.
//
// O WaveType não tem servidor próprio: o navegador fala direto com o Supabase.
//   /auth/v1/*        Supabase Auth (GoTrue): cadastro, login, sessão, senha
//   /rest/v1/<tabela> PostgREST: leitura e gravação nas tabelas, sempre sob RLS
//   /rest/v1/rpc/<fn> PostgREST: funções do banco (regras de negócio)
// Esta especificação descreve as rotas que o front-end chama de fato
// (js/auth.js e js/api/*.js). A página docs/api/index.html a exibe com o
// Swagger UI, e o build publica o mesmo conteúdo em docs/api/openapi.json.

const json = (schema) => ({ 'application/json': { schema } });
const ref = (nome) => ({ $ref: `#/components/schemas/${nome}` });
const lista = (schema) => ({ type: 'array', items: schema });
const ok = (descricao, schema) => ({ 200: { description: descricao, content: json(schema) } });
const ERROS = {
  400: { description: 'Requisição inválida ou regra de negócio recusada', content: json(ref('Erro')) },
  401: { description: 'Sem sessão válida (token ausente ou expirado)', content: json(ref('Erro')) },
  403: { description: 'Sem permissão (RLS ou papel incorreto)', content: json(ref('Erro')) },
};
const SESSAO = [{ apikey: [], bearerAuth: [] }];
const PUBLICO = [{ apikey: [] }];

/** Operação de função do banco: POST /rest/v1/rpc/<nome> com os parâmetros no corpo. */
function rpc({ nome, tag, resumo, descricao, parametros = {}, obrigatorios = Object.keys(parametros), exemplo, resposta, seguranca = SESSAO }) {
  const operacao = {
    tags: [tag],
    summary: resumo,
    description: descricao,
    operationId: nome,
    security: seguranca,
    responses: { ...ok('Resultado da função', resposta), ...ERROS },
  };
  operacao.requestBody = {
    required: true,
    content: json({ type: 'object', required: obrigatorios, properties: parametros, ...(exemplo ? { example: exemplo } : {}) }),
  };
  return { [`/rest/v1/rpc/${nome}`]: { post: operacao } };
}

const filtro = (nome, descricao, exemplo) => ({ name: nome, in: 'query', required: false, description: descricao, schema: { type: 'string' }, example: exemplo });
const SELECT = filtro('select', 'Colunas a devolver (sintaxe PostgREST). Aceita relações, ex.: exercicios(titulo).', '*');
const ORDER = filtro('order', 'Ordenação, ex.: criado_em.desc', 'criado_em.desc');
const LIMIT = { name: 'limit', in: 'query', required: false, description: 'Quantidade máxima de linhas', schema: { type: 'integer', minimum: 1 }, example: 20 };
const PREFER = { name: 'Prefer', in: 'header', required: false, description: 'return=representation devolve a linha gravada', schema: { type: 'string', enum: ['return=representation', 'return=minimal'] }, example: 'return=representation' };

const id = { type: 'integer', format: 'int64' };
const uuid = { type: 'string', format: 'uuid' };
const data = { type: 'string', format: 'date-time' };
const texto = { type: 'string' };
const numero = { type: 'number' };
const inteiro = { type: 'integer' };
const logico = { type: 'boolean' };

export const especificacao = {
  openapi: '3.0.3',
  info: {
    title: 'WaveType API',
    version: '1.0.0',
    description: [
      'API da plataforma WaveType de ensino e avaliação de digitação.',
      '',
      'O front-end conversa direto com o **Supabase**: o *Auth* cuida de cadastro, login e senha; o *PostgREST* expõe as tabelas e as funções do banco. ',
      'Toda leitura e gravação passa pelas políticas de **RLS** do PostgreSQL, então cada pessoa só vê e altera o que o seu papel (usuário, aluno ou professor) permite.',
      '',
      '**Como testar (Try it out):** a chave pública `apikey` já vem preenchida. Se você estiver com a sessão aberta no WaveType neste navegador, o token dela é enviado automaticamente; ',
      'senão, use **POST /auth/v1/token** para entrar e cole o `access_token` em *Authorize › bearerAuth*.',
    ].join('\n'),
    contact: { name: 'WaveType', url: 'https://wavetype.com.br' },
  },
  servers: [{ url: 'https://SEU-PROJETO.supabase.co', description: 'Projeto Supabase do WaveType (definido no build)' }],
  tags: [
    { name: 'Autenticação', description: 'Supabase Auth: cadastro, login, sessão e senha' },
    { name: 'Perfil', description: 'Perfil e tipo de conta' },
    { name: 'Turmas', description: 'Gestão de turmas (professor)' },
    { name: 'Alunos', description: 'Contas escolares e matrículas (professor)' },
    { name: 'Exercícios', description: 'Trilha oficial e atividades dos professores' },
    { name: 'Treino e resultados', description: 'Sessões de digitação e histórico' },
    { name: 'Acompanhamento', description: 'Relatórios, entregas, ranking e conquistas' },
  ],
  paths: {
    // ---------------- Autenticação ----------------
    '/auth/v1/signup': {
      post: {
        tags: ['Autenticação'], summary: 'Criar conta (usuário ou professor)', operationId: 'cadastrar',
        description: 'Usado em cadastro.html. O trigger handle_new_user cria o perfil em public.usuarios; contas de aluno só são criadas pelo professor.',
        security: PUBLICO,
        requestBody: { required: true, content: json({ type: 'object', required: ['email', 'password'], properties: {
          email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password', minLength: 8 },
          data: { type: 'object', properties: { nome: texto, tipo: { type: 'string', enum: ['usuario', 'professor'] } } },
        }, example: { email: 'pessoa@exemplo.com', password: 'Senha-forte-123', data: { nome: 'Pessoa Exemplo', tipo: 'usuario' } } }) },
        responses: { ...ok('Conta criada (confirmação por e-mail, se ativada)', ref('Sessao')), ...ERROS },
      },
    },
    '/auth/v1/token': {
      post: {
        tags: ['Autenticação'], summary: 'Entrar com e-mail e senha', operationId: 'entrar',
        description: 'Devolve a sessão (access_token JWT). O aluno com usuário da escola chama antes rpc/login_escolar para obter o e-mail interno.',
        security: PUBLICO,
        parameters: [{ name: 'grant_type', in: 'query', required: true, schema: { type: 'string', enum: ['password', 'refresh_token'] }, example: 'password' }],
        requestBody: { required: true, content: json({ type: 'object', properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', format: 'password' }, refresh_token: texto },
          example: { email: 'pessoa@exemplo.com', password: 'Senha-forte-123' } }) },
        responses: { ...ok('Sessão aberta', ref('Sessao')), ...ERROS },
      },
    },
    '/auth/v1/user': {
      get: {
        tags: ['Autenticação'], summary: 'Usuário da sessão atual', operationId: 'usuarioAtual',
        description: 'Valida o token no servidor (js/sessao/sessao.js).', security: SESSAO,
        responses: { ...ok('Usuário autenticado', ref('UsuarioAuth')), ...ERROS },
      },
      put: {
        tags: ['Autenticação'], summary: 'Alterar senha ou e-mail da conta', operationId: 'atualizarConta', security: SESSAO,
        requestBody: { required: true, content: json({ type: 'object', properties: { password: { type: 'string', format: 'password' }, email: { type: 'string', format: 'email' } } }) },
        responses: { ...ok('Conta atualizada', ref('UsuarioAuth')), ...ERROS },
      },
    },
    '/auth/v1/recover': {
      post: {
        tags: ['Autenticação'], summary: 'Pedir link de recuperação de senha', operationId: 'recuperarSenha', security: PUBLICO,
        requestBody: { required: true, content: json({ type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email' } } }) },
        responses: { 200: { description: 'Pedido aceito (o e-mail é enviado se a conta existir)' }, ...ERROS },
      },
    },
    '/auth/v1/logout': {
      post: { tags: ['Autenticação'], summary: 'Encerrar a sessão', operationId: 'sair', security: SESSAO, responses: { 204: { description: 'Sessão encerrada' }, ...ERROS } },
    },
    ...rpc({
      nome: 'login_escolar', tag: 'Autenticação', resumo: 'Aluno: trocar usuário da escola pelo e-mail interno', seguranca: PUBLICO,
      descricao: 'Confere usuário e senha (bcrypt) e devolve o e-mail interno da conta escolar, ou null. Bloqueia por 10 min após 8 falhas em 15 min.',
      parametros: { p_login: texto, p_senha: { type: 'string', format: 'password' } }, exemplo: { p_login: 'maria.silva', p_senha: 'senha-do-aluno' },
      resposta: { type: 'string', nullable: true },
    }),

    // ---------------- Perfil ----------------
    '/rest/v1/usuarios': {
      get: {
        tags: ['Perfil'], summary: 'Ler o próprio perfil', operationId: 'lerPerfil',
        description: 'A RLS só devolve a linha de quem está logado.', security: SESSAO,
        parameters: [SELECT, filtro('id', 'Filtro PostgREST, ex.: eq.<uuid>', 'eq.00000000-0000-0000-0000-000000000000')],
        responses: { ...ok('Perfil', lista(ref('Usuario'))), ...ERROS },
      },
    },
    ...rpc({
      nome: 'concluir_cadastro', tag: 'Perfil', resumo: 'Concluir cadastro (tipo e nome) após login com Google',
      parametros: { p_tipo: { type: 'string', enum: ['usuario', 'professor'] }, p_nome: texto }, exemplo: { p_tipo: 'usuario', p_nome: 'Pessoa Exemplo' },
      resposta: ref('Usuario'),
    }),
    ...rpc({
      nome: 'alterar_tipo_conta', tag: 'Perfil', resumo: 'Trocar uma conta de aluno para conta de usuário',
      descricao: 'Só aceita "usuario". Contas de aluno são criadas apenas pelo professor.',
      parametros: { p_tipo: { type: 'string', enum: ['usuario'] } }, exemplo: { p_tipo: 'usuario' }, resposta: { type: 'object', nullable: true },
    }),
    ...rpc({
      nome: 'transferir_conta_escolar', tag: 'Perfil', resumo: 'Aluno: transformar a conta escolar em conta pessoal',
      descricao: 'Sai das turmas; professor e escola deixam de ver os dados individuais e as médias que os usam.', parametros: {}, resposta: { type: 'object', nullable: true },
    }),

    // ---------------- Turmas ----------------
    '/rest/v1/turmas': {
      get: {
        tags: ['Turmas'], summary: 'Listar turmas visíveis', operationId: 'listarTurmas', security: SESSAO,
        description: 'Professor vê as próprias; aluno vê as turmas em que está matriculado.',
        parameters: [SELECT, filtro('id', 'Filtro PostgREST, ex.: in.(1,2)', 'in.(1,2)'), ORDER],
        responses: { ...ok('Turmas', lista(ref('Turma'))), ...ERROS },
      },
      post: {
        tags: ['Turmas'], summary: 'Criar turma', operationId: 'criarTurma', security: SESSAO,
        description: 'Só professor (política turmas_insert). O código de convite é gerado pelo banco; o ano letivo é validado (ano atual até +5).',
        parameters: [PREFER],
        requestBody: { required: true, content: json({ ...ref('TurmaNova') }) },
        responses: { 201: { description: 'Turma criada', content: json(lista(ref('Turma'))) }, ...ERROS },
      },
      patch: {
        tags: ['Turmas'], summary: 'Editar, encerrar ou reabrir turma', operationId: 'atualizarTurma', security: SESSAO,
        description: 'Encerrar = status "encerrada"; reabrir = "ativa". Só o professor dono.',
        parameters: [{ ...filtro('id', 'Turma a alterar, ex.: eq.1', 'eq.1'), required: true }, PREFER],
        requestBody: { required: true, content: json({ type: 'object', properties: {
          nome: texto, descricao: texto, ano_letivo: texto, status: { type: 'string', enum: ['ativa', 'encerrada'] }, modo_erros: { type: 'string', enum: ['fluxo', 'correcao'], nullable: true },
        }, example: { status: 'encerrada' } }) },
        responses: { 200: { description: 'Turma alterada', content: json(lista(ref('Turma'))) }, ...ERROS },
      },
    },
    ...rpc({
      nome: 'resumo_turmas_professor', tag: 'Turmas', resumo: 'Professor: turmas com alunos, atividades e médias', parametros: {},
      resposta: lista({ type: 'object', properties: { id, nome: texto, descricao: texto, ano_letivo: texto, status: texto, codigo_convite: texto, criado_em: data, alunos: inteiro, atividades: inteiro, sessoes: inteiro, ppm_medio: numero, precisao_media: numero } }),
    }),
    ...rpc({ nome: 'excluir_turma', tag: 'Turmas', resumo: 'Excluir turma sem resultados', parametros: { p_turma_id: id }, exemplo: { p_turma_id: 1 }, resposta: { type: 'object', nullable: true } }),
    ...rpc({ nome: 'regenerar_codigo_turma', tag: 'Turmas', resumo: 'Gerar novo código da turma', parametros: { p_turma_id: id }, exemplo: { p_turma_id: 1 }, resposta: texto }),

    // ---------------- Alunos ----------------
    ...rpc({
      nome: 'professor_criar_alunos', tag: 'Alunos', resumo: 'Criar contas de alunos na turma (cadastro manual)',
      descricao: 'Cria as contas escolares (usuário + senha) e matricula na turma. Limite: 50 envios por minuto, 300 contas por hora e 1000 por dia, por professor.',
      parametros: { p_turma_id: id, p_alunos: lista(ref('AlunoNovo')) },
      exemplo: { p_turma_id: 1, p_alunos: [{ nome: 'Maria Silva', login_base: 'maria.silva', senha: 'tucano472' }] },
      resposta: lista({ type: 'object', properties: { novo_id: uuid, novo_nome: texto, novo_login: texto } }),
    }),
    ...rpc({
      nome: 'professor_importar_alunos', tag: 'Alunos', resumo: 'Importar alunos de planilha (CSV/XLSX já lida no navegador)',
      descricao: 'Mesmo formato de professor_criar_alunos; devolve a situação de cada linha (criado, já existente, ignorado).',
      parametros: { p_turma_id: id, p_alunos: lista(ref('AlunoNovo')) },
      exemplo: { p_turma_id: 1, p_alunos: [{ nome: 'João Souza', login_base: 'joao.souza', senha: 'garca318' }] },
      resposta: lista({ type: 'object', properties: { indice: inteiro, nome: texto, situacao: texto, novo_id: uuid, novo_login: texto } }),
    }),
    ...rpc({
      nome: 'professor_redefinir_senha_aluno', tag: 'Alunos', resumo: 'Redefinir a senha de um aluno',
      parametros: { p_aluno_id: uuid, p_senha: { type: 'string', format: 'password' } }, exemplo: { p_aluno_id: '00000000-0000-0000-0000-000000000000', p_senha: 'nova-senha-1' },
      resposta: { type: 'string', description: 'Usuário (login) do aluno' },
    }),
    ...rpc({
      nome: 'professor_alterar_login_aluno', tag: 'Alunos', resumo: 'Trocar o usuário da escola de um aluno',
      parametros: { p_aluno_id: uuid, p_login: texto }, exemplo: { p_aluno_id: '00000000-0000-0000-0000-000000000000', p_login: 'maria.santos' }, resposta: texto,
    }),
    ...rpc({
      nome: 'alunos_da_turma', tag: 'Alunos', resumo: 'Alunos ativos da turma com estatísticas', parametros: { p_turma_id: id }, exemplo: { p_turma_id: 1 },
      resposta: lista({ type: 'object', properties: { aluno_id: uuid, nome: texto, email: texto, entrou_em: data, sessoes: inteiro, ppm_medio: numero, precisao_media: numero, atividades_concluidas: inteiro, ultima_pratica: data, codigo_aluno: texto } }),
    }),
    ...rpc({
      nome: 'buscar_aluno_por_codigo', tag: 'Alunos', resumo: 'Procurar aluno já cadastrado pelo código individual',
      parametros: { p_turma_id: id, p_codigo: texto }, exemplo: { p_turma_id: 1, p_codigo: 'K7P2QX' },
      resposta: lista({ type: 'object', properties: { aluno_id: uuid, nome: texto, codigo_aluno: texto, turmas_ativas: inteiro, ja_na_turma: logico, matricula_inativa: logico } }),
    }),
    ...rpc({
      nome: 'adicionar_aluno_existente', tag: 'Alunos', resumo: 'Adicionar ou reativar aluno na turma pelo código',
      parametros: { p_turma_id: id, p_codigo: texto }, exemplo: { p_turma_id: 1, p_codigo: 'K7P2QX' },
      resposta: { type: 'string', enum: ['adicionado', 'reativado', 'ja_estava'] },
    }),
    ...rpc({
      nome: 'remover_aluno_da_turma', tag: 'Alunos', resumo: 'Remover aluno da turma (resultados são mantidos)',
      parametros: { p_turma_id: id, p_aluno_id: uuid }, exemplo: { p_turma_id: 1, p_aluno_id: '00000000-0000-0000-0000-000000000000' }, resposta: { type: 'object', nullable: true },
    }),

    // ---------------- Exercícios ----------------
    '/rest/v1/exercicios': {
      get: {
        tags: ['Exercícios'], summary: 'Listar exercícios visíveis', operationId: 'listarExercicios', security: SESSAO,
        description: 'Trilha oficial (nivel_trilha preenchido) e atividades das turmas do aluno ou do professor, conforme a RLS.',
        parameters: [SELECT, filtro('id', 'Ex.: eq.10', 'eq.10'), filtro('nivel_trilha', 'Ex.: not.is.null', 'not.is.null'), filtro('order', 'Ex.: nivel_trilha.asc,ordem.asc', 'nivel_trilha.asc,ordem.asc')],
        responses: { ...ok('Exercícios', lista(ref('Exercicio'))), ...ERROS },
      },
    },
    ...rpc({
      nome: 'salvar_atividade', tag: 'Exercícios', resumo: 'Professor: criar ou editar atividade e definir as turmas',
      descricao: 'p_id nulo cria; preenchido edita. Texto de referência, dificuldade, tempo máximo (10 a 3600 s), prazo, precisão mínima e turmas destinatárias.',
      parametros: {
        p_id: { ...id, nullable: true }, p_titulo: texto, p_instrucoes: { type: 'string', nullable: true }, p_texto: texto,
        p_nivel: { type: 'string', enum: ['facil', 'medio', 'avancado'] }, p_tempo_limite_seg: { type: 'integer', minimum: 10, maximum: 3600 },
        p_prazo: { ...data, nullable: true }, p_meta_precisao: { type: 'number', minimum: 0, maximum: 100, nullable: true },
        p_turmas: lista(id), p_publicado: logico,
      },
      obrigatorios: ['p_titulo', 'p_texto', 'p_nivel', 'p_tempo_limite_seg', 'p_turmas'],
      exemplo: { p_id: null, p_titulo: 'Fileira do meio', p_instrucoes: null, p_texto: 'asdf jklç asdf jklç', p_nivel: 'facil', p_tempo_limite_seg: 120, p_prazo: null, p_meta_precisao: 85, p_turmas: [1], p_publicado: true },
      resposta: { ...id, description: 'ID da atividade' },
    }),
    ...rpc({
      nome: 'excluir_atividade', tag: 'Exercícios', resumo: 'Excluir atividade (arquiva se já tiver resultados)',
      parametros: { p_id: id }, exemplo: { p_id: 10 }, resposta: { type: 'string', enum: ['excluida', 'arquivada'] },
    }),
    ...rpc({
      nome: 'atividades_do_professor', tag: 'Exercícios', resumo: 'Professor: atividades com turmas e entregas', parametros: {},
      resposta: lista({ type: 'object', properties: { id, titulo: texto, instrucoes: texto, texto_referencia: texto, nivel: texto, tempo_limite_seg: inteiro, prazo: data, meta_precisao: numero, publicado: logico, criado_em: data, turmas: lista({ type: 'object', properties: { id, nome: texto } }), entregas: inteiro, alunos_concluiram: inteiro } }),
    }),
    ...rpc({
      nome: 'minhas_atividades', tag: 'Exercícios', resumo: 'Aluno: atividades das minhas turmas e a situação de cada uma', parametros: {},
      resposta: lista({ type: 'object', properties: { id, titulo: texto, instrucoes: texto, nivel: texto, tempo_limite_seg: inteiro, prazo: data, meta_precisao: numero, turma_id: id, turmas: texto, professor_nome: texto, tentativas: inteiro, melhor_precisao: numero, melhor_ppm: numero, concluida: logico, concluida_em: data, situacao: { type: 'string', enum: ['pendente', 'concluida', 'atrasada'] } } }),
    }),

    // ---------------- Treino e resultados ----------------
    '/rest/v1/resultados': {
      get: {
        tags: ['Treino e resultados'], summary: 'Histórico de sessões', operationId: 'listarResultados', security: SESSAO,
        description: 'Cada pessoa vê as próprias sessões; o professor vê as das suas turmas (exceto contas transferidas).',
        parameters: [{ ...SELECT, example: 'id,ppm,precisao,acertos,erros,tempo_seg,concluido,criado_em,exercicios(titulo)' }, filtro('aluno_id', 'Ex.: eq.<uuid>', 'eq.00000000-0000-0000-0000-000000000000'), ORDER, LIMIT],
        responses: { ...ok('Sessões', lista(ref('Resultado'))), ...ERROS },
      },
      post: {
        tags: ['Treino e resultados'], summary: 'Salvar sessão concluída', operationId: 'registrarResultado', security: SESSAO,
        description: 'Chamado ao terminar o treino (js/api/resultados.js). O trigger resultados_validar decide se a sessão conclui o exercício (precisão mínima e tempo máximo); os triggers seguintes atualizam XP, sequência e conquistas.',
        parameters: [PREFER],
        requestBody: { required: true, content: json(ref('ResultadoNovo')) },
        responses: { 201: { description: 'Sessão gravada', content: json(lista(ref('Resultado'))) }, ...ERROS },
      },
    },
    ...rpc({
      nome: 'registrar_detalhes_resultado', tag: 'Treino e resultados', resumo: 'Gravar o detalhe palavra a palavra de uma sessão',
      parametros: { p_resultado_id: id, p_detalhes: { type: 'object', properties: { palavras: lista(lista(texto)), erros_por_tecla: { type: 'object', additionalProperties: inteiro }, ppm_bruto: numero, consistencia: numero } } },
      exemplo: { p_resultado_id: 1, p_detalhes: { palavras: [['imagem', 'imagen', '1']], erros_por_tecla: { m: 1 }, ppm_bruto: 20, consistencia: 28 } },
      resposta: { type: 'object', nullable: true },
    }),

    // ---------------- Acompanhamento ----------------
    ...rpc({
      nome: 'entregas_da_atividade', tag: 'Acompanhamento', resumo: 'Professor: situação de cada aluno numa atividade',
      parametros: { p_exercicio_id: id }, exemplo: { p_exercicio_id: 10 },
      resposta: lista({ type: 'object', properties: { aluno_id: uuid, nome: texto, codigo_aluno: texto, turma_id: id, turma_nome: texto, tentativas: inteiro, concluida: logico, melhor_precisao: numero, melhor_ppm: numero, menor_tempo: inteiro, media_erros: numero, ultima_tentativa: data, com_detalhe: logico } }),
    }),
    ...rpc({
      nome: 'tentativas_do_aluno', tag: 'Acompanhamento', resumo: 'Professor: tentativas de um aluno, com o que foi digitado',
      parametros: { p_exercicio_id: id, p_aluno_id: uuid }, exemplo: { p_exercicio_id: 10, p_aluno_id: '00000000-0000-0000-0000-000000000000' },
      resposta: lista({ type: 'object', properties: { resultado_id: id, criado_em: data, ppm: numero, precisao: numero, acertos: inteiro, erros: inteiro, tempo_seg: inteiro, tempo_limite_seg: inteiro, concluido: logico, concluiu_texto: logico, detalhes: { type: 'object' } } }),
    }),
    ...rpc({
      nome: 'ranking_turma', tag: 'Acompanhamento', resumo: 'Ranking anônimo da turma (top 5 + a sua posição)',
      descricao: 'Pontuação = média de WPM × precisão ÷ 100 dos 20 treinos concluídos mais recentes. Nunca devolve nomes de colegas.',
      parametros: { p_turma_id: id }, exemplo: { p_turma_id: 1 },
      resposta: lista({ type: 'object', properties: { posicao: inteiro, animal: texto, emoji: texto, pontuacao: numero, ppm: numero, precisao: numero, treinos: inteiro, voce: logico, participantes: inteiro } }),
    }),
    ...rpc({
      nome: 'ranking_turma_professor', tag: 'Acompanhamento', resumo: 'Professor: ranking da turma com os nomes',
      parametros: { p_turma_id: id }, exemplo: { p_turma_id: 1 },
      resposta: lista({ type: 'object', properties: { posicao: inteiro, aluno_id: uuid, nome: texto, pontuacao: numero, ppm: numero, precisao: numero, treinos: inteiro, participantes: inteiro } }),
    }),
    ...rpc({
      nome: 'progresso_conquistas', tag: 'Acompanhamento', resumo: 'Conquistas e progresso de quem está logado', parametros: {},
      resposta: lista({ type: 'object', properties: { conquista_id: id, codigo: texto, titulo: texto, descricao: texto, icone: texto, categoria: texto, ordem: inteiro, atual: numero, alvo: numero, desbloqueada: logico, desbloqueada_em: data } }),
    }),
  },
  components: {
    securitySchemes: {
      apikey: { type: 'apiKey', in: 'header', name: 'apikey', description: 'Chave pública (anon) do projeto Supabase. Já preenchida nesta página.' },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'access_token da sessão (POST /auth/v1/token). A RLS usa o usuário deste token.' },
    },
    schemas: {
      Erro: { type: 'object', properties: { code: texto, message: texto, details: { type: 'string', nullable: true }, hint: { type: 'string', nullable: true } } },
      Sessao: { type: 'object', properties: { access_token: texto, token_type: { type: 'string', example: 'bearer' }, expires_in: inteiro, refresh_token: texto, user: ref('UsuarioAuth') } },
      UsuarioAuth: { type: 'object', properties: { id: uuid, email: { type: 'string', format: 'email' }, role: texto, app_metadata: { type: 'object' }, user_metadata: { type: 'object' } } },
      Usuario: { type: 'object', properties: {
        id: uuid, nome: texto, email: texto, tipo: { type: 'string', enum: ['usuario', 'aluno', 'professor'] }, tipo_definido: logico, ativo: logico,
        xp: inteiro, nivel: inteiro, sequencia_dias: inteiro, ultima_pratica_em: { type: 'string', format: 'date', nullable: true }, codigo_aluno: texto, criado_em: data,
      } },
      Turma: { type: 'object', properties: {
        id, nome: texto, descricao: { type: 'string', nullable: true }, ano_letivo: { type: 'string', example: '2026 · 1º semestre' },
        status: { type: 'string', enum: ['ativa', 'encerrada'] }, codigo_convite: texto, modo_erros: { type: 'string', enum: ['fluxo', 'correcao'], nullable: true }, professor_id: uuid, criado_em: data,
      } },
      TurmaNova: { type: 'object', required: ['nome', 'professor_id'], properties: {
        nome: { type: 'string', maxLength: 60 }, descricao: { type: 'string', nullable: true }, ano_letivo: { type: 'string', example: '2026 · 1º semestre' },
        professor_id: { ...uuid, description: 'Deve ser o id de quem está logado' }, modo_erros: { type: 'string', enum: ['fluxo', 'correcao'], nullable: true },
      }, example: { nome: '1º Ano A', descricao: 'Turma da manhã', ano_letivo: '2026 · 1º semestre', professor_id: '00000000-0000-0000-0000-000000000000' } },
      AlunoNovo: { type: 'object', required: ['nome', 'login_base', 'senha'], properties: { nome: texto, login_base: { type: 'string', example: 'maria.silva' }, senha: { type: 'string', format: 'password' } } },
      Exercicio: { type: 'object', properties: {
        id, titulo: texto, texto_referencia: texto, instrucoes: { type: 'string', nullable: true }, nivel: { type: 'string', enum: ['facil', 'medio', 'avancado'] },
        nivel_trilha: { type: 'integer', nullable: true, description: 'Preenchido só na trilha oficial' }, ordem: { type: 'integer', nullable: true },
        tempo_limite_seg: inteiro, prazo: { ...data, nullable: true }, meta_precisao: { type: 'number', nullable: true }, publicado: logico,
      } },
      Resultado: { type: 'object', properties: {
        id, aluno_id: uuid, exercicio_id: id, turma_id: { ...id, nullable: true }, ppm: { type: 'number', description: 'Velocidade (palavras por minuto, 5 caracteres = 1 palavra)' },
        precisao: { type: 'number', description: 'Teclas corretas ÷ teclas digitadas × 100' }, acertos: { type: 'integer', description: 'Caracteres corretos' }, erros: { type: 'integer', description: 'Caracteres incorretos' },
        tempo_seg: inteiro, concluido: logico, concluiu_texto: logico, criado_em: data,
      } },
      ResultadoNovo: { type: 'object', required: ['aluno_id', 'exercicio_id', 'ppm', 'precisao', 'acertos', 'erros', 'tempo_seg'], properties: {
        aluno_id: { ...uuid, description: 'Deve ser o id de quem está logado' }, exercicio_id: id, turma_id: { ...id, nullable: true },
        ppm: numero, precisao: { type: 'number', minimum: 0, maximum: 100 }, acertos: { type: 'integer', minimum: 0 }, erros: { type: 'integer', minimum: 0 },
        tempo_seg: { type: 'integer', minimum: 0, maximum: 3600 }, concluiu_texto: logico,
      }, example: { aluno_id: '00000000-0000-0000-0000-000000000000', exercicio_id: 1, turma_id: null, ppm: 19, precisao: 98, acertos: 40, erros: 1, tempo_seg: 30, concluiu_texto: true } },
    },
  },
};

/** Cópia da especificação apontando para o projeto Supabase informado. */
export function especificacaoPara(urlSupabase) {
  const copia = JSON.parse(JSON.stringify(especificacao));
  if (urlSupabase) copia.servers = [{ url: urlSupabase.replace(/\/+$/, ''), description: 'Projeto Supabase do WaveType' }];
  return copia;
}
