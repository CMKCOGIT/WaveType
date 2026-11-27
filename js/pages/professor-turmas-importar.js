// js/pages/professor-turmas-importar.js
// Turmas › "Importar turmas": uma planilha com as colunas Turma e Nome
// completo. Turma que não existe é criada (ano letivo atual); cada turma
// recebe os alunos novos pela mesma importação de Alunos
// (professor_importar_alunos), que gera usuário e senha da escola.
import { criarTurma, listarAlunosDaTurma } from '../api/turmas.js';
import { importarAlunosNaTurma } from '../api/contas-escolares.js';
import { prepararImportacaoTurmas, decodificarCsv, lerCsv, MAX_ALUNOS_IMPORTACAO, MAX_TURMAS_IMPORTACAO } from '../contas/planilha.js';
import { esperaParaEnviar, registrarEnvio, mensagemDeEspera, travarComContagem } from '../contas/limite-cadastro.js';
import { htmlDosCartoes, ligarCopiar, imprimirCartoes, exportarPdfDosAlunos } from '../ui/cartoes-acesso.js';
import { anoAtual } from '../turmas/periodo.js';

const $ = (seletor) => document.querySelector(seletor);
const TEXTO_ALVO = 'Clique para escolher ou arraste a planilha aqui';
let XLSX_CACHE = null;
const xlsx = async () => (XLSX_CACHE ??= await import('xlsx'));

function escapar(t) {
  const d = document.createElement('div');
  d.textContent = t ?? '';
  return d.innerHTML;
}

/**
 * Liga o painel. `obterTurmas()` devolve as turmas já carregadas;
 * `aoConcluir()` recarrega a grade de turmas depois da importação.
 */
export function montarImportacaoDeTurmas({ obterTurmas, aoConcluir }) {
  const painel = $('[data-painel-importar-turmas]');
  const entrada = $('[data-arquivo-turmas]');
  const alvo = $('[data-arquivo-alvo-turmas]');
  const nomeArquivo = $('[data-arquivo-nome-turmas]');
  const feedback = $('[data-feedback-importar-turmas]');
  const previa = $('[data-previa-turmas]');
  const botaoConfirmar = $('[data-confirmar-importar-turmas]');
  const painelCartoes = $('[data-credenciais-turmas]');
  const areaCartoes = $('[data-cartoes-turmas]');
  let matriz = null;
  let importacao = null;
  let contasNaTela = [];

  const avisar = (texto, erro = false) => {
    feedback.textContent = texto;
    feedback.hidden = false;
    feedback.classList.toggle('is-erro', erro);
  };

  $('[data-abrir-importar-turmas]').addEventListener('click', () => {
    painel.hidden = false;
    $('[data-form-turma]')?.setAttribute('hidden', '');
    painel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('[data-baixar-modelo-turmas]').addEventListener('click', async (evento) => {
    const botao = evento.currentTarget;
    botao.disabled = true;
    try {
      const X = await xlsx();
      const planilha = X.utils.book_new();
      const aba = X.utils.aoa_to_sheet([
        ['Turma', 'Nome completo'],
        ['1º Ano A', 'Maria Silva Santos'],
        ['1º Ano A', 'João Pedro Souza'],
        ['2º Ano B', 'Ana Beatriz Lima'],
      ]);
      aba['!cols'] = [{ wch: 28 }, { wch: 42 }];
      X.utils.book_append_sheet(planilha, aba, 'Turmas e alunos');
      const instrucoes = X.utils.aoa_to_sheet([
        ['Como preencher'],
        ['1. Um aluno por linha: o nome da turma na coluna "Turma" e o nome completo na coluna "Nome completo".'],
        ['2. Apague os exemplos antes de importar.'],
        ['3. Turma com o mesmo nome de uma turma sua (sem diferença de acento ou maiúscula) recebe os alunos nela.'],
        ['4. Turma que ainda não existe é criada no ano letivo atual. Depois dá para editar em Turmas.'],
        ['5. Envie em Turmas > Importar turmas. Você confere a prévia antes de confirmar.'],
        ['6. Cada aluno novo ganha um usuário da escola e uma senha, mostrados uma única vez nos cartões de acesso.'],
      ]);
      instrucoes['!cols'] = [{ wch: 110 }];
      X.utils.book_append_sheet(planilha, instrucoes, 'Instruções');
      X.writeFile(planilha, 'modelo-importar-turmas-wavetype.xlsx');
    } catch (erro) {
      avisar(`Não foi possível gerar o modelo: ${erro.message}`, true);
    } finally {
      botao.disabled = false;
    }
  });

  entrada.addEventListener('change', () => entrada.files?.[0] && lerArquivo(entrada.files[0]));
  ['dragenter', 'dragover'].forEach((tipo) =>
    alvo.addEventListener(tipo, (evento) => {
      evento.preventDefault();
      alvo.classList.add('is-arrastando');
    })
  );
  ['dragleave', 'drop'].forEach((tipo) => alvo.addEventListener(tipo, () => alvo.classList.remove('is-arrastando')));
  alvo.addEventListener('drop', (evento) => {
    evento.preventDefault();
    const arquivo = evento.dataTransfer?.files?.[0];
    if (arquivo) lerArquivo(arquivo);
  });

  async function lerArquivo(arquivo) {
    feedback.hidden = true;
    previa.hidden = true;
    importacao = null;
    matriz = null;
    const extensao = (arquivo.name.split('.').pop() || '').toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(extensao)) {
      entrada.value = '';
      return avisar('Formato não aceito. Envie uma planilha .xlsx, .xls ou .csv.', true);
    }
    if (arquivo.size > 5 * 1024 * 1024) {
      entrada.value = '';
      return avisar('Arquivo muito grande (máximo de 5 MB).', true);
    }
    nomeArquivo.textContent = `Lendo ${arquivo.name}…`;
    try {
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      if (extensao === 'csv') {
        matriz = lerCsv(decodificarCsv(bytes));
      } else {
        const X = await xlsx();
        const planilha = X.read(bytes, { type: 'array', cellDates: true });
        matriz = X.utils.sheet_to_json(planilha.Sheets[planilha.SheetNames[0]], { header: 1, blankrows: false, defval: '', raw: false });
      }
      nomeArquivo.textContent = arquivo.name;
      await montarPrevia();
    } catch (erro) {
      console.error(erro);
      nomeArquivo.textContent = TEXTO_ALVO;
      entrada.value = '';
      avisar('Não foi possível ler este arquivo. Confira se ele abre no Excel e se não tem senha.', true);
    }
  }

  async function montarPrevia() {
    const turmas = obterTurmas();
    // 1ª leitura descobre quais turmas existentes aparecem; depois busca quem já está nelas.
    const primeira = prepararImportacaoTurmas(matriz, turmas);
    if (primeira.erro) return avisar(primeira.erro, true);
    const ids = primeira.grupos.filter((g) => !g.nova).map((g) => g.turmaId);
    const alunosPorTurma = new Map(
      await Promise.all(ids.map(async (id) => [id, (await listarAlunosDaTurma(id)).map((a) => a.nome)]))
    );
    const { grupos, linhas, resumo } = prepararImportacaoTurmas(matriz, turmas, alunosPorTurma);
    if (!linhas.length) return avisar('A planilha não tem alunos. Preencha as colunas “Turma” e “Nome completo”.', true);
    importacao = { grupos, resumo };
    feedback.hidden = true;

    const limite = [];
    if (resumo.novos > MAX_ALUNOS_IMPORTACAO) limite.push(`no máximo ${MAX_ALUNOS_IMPORTACAO} alunos novos`);
    if (resumo.turmasNovas > MAX_TURMAS_IMPORTACAO) limite.push(`no máximo ${MAX_TURMAS_IMPORTACAO} turmas novas`);
    $('[data-resumo-turmas]').innerHTML = `
      <div><strong>${resumo.novos}</strong><span>${resumo.novos === 1 ? 'aluno novo' : 'alunos novos'}</span></div>
      <div class="is-neutro"><strong>${resumo.turmasNovas}</strong><span>${resumo.turmasNovas === 1 ? 'turma nova' : 'turmas novas'}</span></div>
      <div class="is-neutro"><strong>${resumo.jaNaTurma + resumo.repetidos}</strong><span>já na turma ou repetidos</span></div>
      <div class="${resumo.invalidos ? 'is-erro' : 'is-neutro'}"><strong>${resumo.invalidos}</strong><span>com erro</span></div>
      <p>${grupos
        .map((g) => `<strong>${escapar(g.nome)}</strong> ${g.nova ? '(nova)' : '(já existe)'}: ${g.novos} ${g.novos === 1 ? 'aluno' : 'alunos'}`)
        .join(' · ') || 'Nenhuma turma válida.'}${
        limite.length ? ` <strong>Divida a planilha: ${limite.join(' e ')} por importação.</strong>` : ''
      }</p>`;
    const rotulos = { novo: 'Novo', ja_na_turma: 'Já na turma', repetido: 'Repetido', invalido: 'Erro' };
    $('[data-linhas-turmas]').innerHTML = linhas
      .map((l) => `<tr class="importar-${l.situacao}"><td class="mono">${l.linha}</td><td>${escapar(l.turma || '—')}</td><td>${escapar(l.nome || '—')}</td>
        <td><span class="situacao situacao-${l.situacao}">${rotulos[l.situacao]}</span>${l.motivo ? `<small>${escapar(l.motivo)}</small>` : ''}</td></tr>`)
      .join('');
    const podeImportar = resumo.novos > 0 && !resumo.acimaDoLimite;
    botaoConfirmar.disabled = !podeImportar;
    botaoConfirmar.textContent = resumo.acimaDoLimite
      ? 'Acima do limite'
      : resumo.novos
        ? `Importar ${resumo.novos} ${resumo.novos === 1 ? 'aluno' : 'alunos'}${resumo.turmasNovas ? ` e criar ${resumo.turmasNovas} ${resumo.turmasNovas === 1 ? 'turma' : 'turmas'}` : ''}`
        : 'Nada novo para importar';
    previa.hidden = false;
  }

  function limpar() {
    importacao = null;
    matriz = null;
    entrada.value = '';
    previa.hidden = true;
    nomeArquivo.textContent = TEXTO_ALVO;
  }

  $('[data-cancelar-importar-turmas]').addEventListener('click', () => {
    limpar();
    feedback.hidden = true;
    painel.hidden = true;
  });

  botaoConfirmar.addEventListener('click', async () => {
    if (!importacao) return;
    const grupos = importacao.grupos.filter((g) => g.novos > 0 || g.nova);
    const { resumo } = importacao;
    const pergunta = `Criar ${resumo.novos} ${resumo.novos === 1 ? 'conta de aluno' : 'contas de aluno'}${
      resumo.turmasNovas ? ` e ${resumo.turmasNovas} ${resumo.turmasNovas === 1 ? 'turma nova' : 'turmas novas'}` : ''
    }?`;
    if (!confirm(pergunta)) return;
    const espera = esperaParaEnviar();
    if (espera) {
      avisar(mensagemDeEspera(espera), true);
      return travarComContagem(botaoConfirmar, espera, { aoTerminar: () => importacao && montarPrevia() });
    }

    botaoConfirmar.disabled = true;
    const criados = [];
    const turmasCriadas = [];
    let falha = null;
    for (const [i, grupo] of grupos.entries()) {
      botaoConfirmar.textContent = `Importando… turma ${i + 1} de ${grupos.length}`;
      try {
        let turmaId = grupo.turmaId;
        if (grupo.nova) {
          turmaId = (await criarTurma({ nome: grupo.nome, ano_letivo: String(anoAtual()) })).id;
          turmasCriadas.push(grupo.nome);
        }
        const nomes = grupo.linhas.filter((l) => l.situacao === 'novo').map((l) => l.nome);
        if (!nomes.length) continue;
        registrarEnvio();
        const resultado = await importarAlunosNaTurma(turmaId, nomes);
        criados.push(...resultado.criados.map((c) => ({ ...c, turma: grupo.nome, turmaId })));
      } catch (erro) {
        criados.push(...(erro.criadosAntes ?? []).map((c) => ({ ...c, turma: grupo.nome })));
        falha = `Parou em “${grupo.nome}”: ${erro.message}`;
        break;
      }
    }

    limpar();
    const partes = [];
    if (turmasCriadas.length) partes.push(`${turmasCriadas.length} ${turmasCriadas.length === 1 ? 'turma criada' : 'turmas criadas'}`);
    partes.push(`${criados.length} ${criados.length === 1 ? 'aluno cadastrado' : 'alunos cadastrados'}`);
    avisar(falha ? `${partes.join(' · ')}. ${falha} O que foi criado antes já está salvo; envie a planilha de novo para continuar (quem já entrou é ignorado).` : `${partes.join(' · ')}.`, Boolean(falha));
    if (criados.length) mostrarCartoes(criados);
    await aoConcluir();
  });

  // ---------- Cartões de acesso ----------
  ligarCopiar(areaCartoes, () => contasNaTela);

  function mostrarCartoes(contas) {
    contasNaTela = contas;
    areaCartoes.innerHTML = htmlDosCartoes(contas);
    painelCartoes.hidden = false;
    painelCartoes.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('[data-imprimir-cartoes-turmas]').addEventListener('click', () => imprimirCartoes(areaCartoes));
  $('[data-pdf-turmas]').addEventListener('click', async (evento) => {
    const botao = evento.currentTarget;
    botao.disabled = true;
    try {
      const ids = [...new Set(contasNaTela.map((c) => c.turmaId).filter(Boolean))];
      const alunos = (await Promise.all(ids.map((id) => listarAlunosDaTurma(id)))).flat();
      const codigos = new Map(alunos.map((a) => [a.aluno_id, a.codigo_aluno]));
      await exportarPdfDosAlunos(contasNaTela, { codigos, titulo: 'Alunos cadastrados por turma' });
    } catch (erro) {
      alert(`Não foi possível gerar o PDF: ${erro.message}`);
    } finally {
      botao.disabled = false;
    }
  });
  $('[data-fechar-credenciais-turmas]').addEventListener('click', () => {
    if (!confirm('As senhas não aparecem de novo. Já imprimiu ou exportou os cartões?')) return;
    contasNaTela = [];
    areaCartoes.innerHTML = '';
    painelCartoes.hidden = true;
  });
}
