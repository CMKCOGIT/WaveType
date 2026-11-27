// js/pages/professor-turmas.js
import { LIMITES, erroDeLimite } from '../regras.js';
import { exigirPapel } from '../auth.js';
import { listarMinhasTurmas, criarTurma, atualizarTurma, excluirTurma, modosDeErroDasTurmas } from '../api/turmas.js';
import { TIPOS_DE_PERIODO, ANOS_A_FRENTE, anoAtual, montarAnoLetivo, lerAnoLetivo, validarAnoLetivo } from '../turmas/periodo.js';
import { montarImportacaoDeTurmas } from './professor-turmas-importar.js';

const botaoAbrir = document.querySelector('[data-abrir-form-turma]');
const form = document.querySelector('[data-form-turma]');
const grid = document.querySelector('[data-grid-turmas]');
const feedback = document.querySelector('[data-feedback]');
const feedbackForm = document.querySelector('[data-feedback-form]');
let turmasCarregadas = [];
let modosDeErro = new Map();

iniciar();

async function iniciar() {
  const perfil = await exigirPapel('professor');
  if (!perfil) return;
  await carregarTurmas();
  montarImportacaoDeTurmas({ obterTurmas: () => turmasCarregadas, aoConcluir: carregarTurmas });
  // Vindo do botão "Criar nova turma" (ex.: formulário de exercícios): abre o formulário.
  const parametros = new URLSearchParams(location.search);
  if (parametros.get('nova') === '1') {
    parametros.delete('nova');
    history.replaceState(null, '', location.pathname + (parametros.size ? `?${parametros}` : '') + location.hash);
    abrirFormulario();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

botaoAbrir.addEventListener('click', () => abrirFormulario());
document.querySelector('[data-cancelar-turma]').addEventListener('click', fecharFormulario);

// ---------- Ano letivo e período ----------
const campoAno = form.elements.ano;
const campoTipo = form.elements.tipo_periodo;
const campoNumero = form.elements.numero_periodo;
const ajudaPeriodo = document.querySelector('[data-ajuda-periodo]');
let anoLetivoOriginal = '';
let periodoAlterado = false;
[campoAno, campoTipo, campoNumero].forEach((campo) => campo.addEventListener('input', () => (periodoAlterado = true)));

function preencherAnos(anoGravado = null) {
  const atual = anoAtual();
  const anos = Array.from({ length: ANOS_A_FRENTE + 1 }, (_, i) => atual + i);
  // Turma antiga de um ano que já passou: o ano dela aparece (para editar
  // outros campos), mas não pode ser escolhido para uma turma nova.
  const antigo = anoGravado && anoGravado < atual ? `<option value="${anoGravado}">${anoGravado} (ano encerrado)</option>` : '';
  campoAno.innerHTML = antigo + anos.map((a) => `<option value="${a}">${a}</option>`).join('');
  campoAno.value = String(anoGravado ?? atual);
}

function atualizarCampoNumero() {
  const info = TIPOS_DE_PERIODO[campoTipo.value];
  campoNumero.disabled = !info;
  if (!info) {
    campoNumero.value = '';
    ajudaPeriodo.textContent = 'Escolha o ano (o atual ou um dos próximos). Se a turma for de um período, escolha o tipo e digite o número.';
    return;
  }
  campoNumero.max = String(info.quantidade);
  campoNumero.required = true;
  ajudaPeriodo.textContent = `${info.rotulo}: digite um número de 1 a ${info.quantidade}.`;
}
campoTipo.addEventListener('change', () => {
  atualizarCampoNumero();
  if (!campoNumero.disabled) campoNumero.focus();
});

function anoLetivoDoFormulario() {
  return { ano: Number(campoAno.value), tipo: campoTipo.value, numero: campoNumero.value === '' ? null : Number(campoNumero.value) };
}

function abrirFormulario(turma = null) {
  document.querySelector('[data-painel-importar-turmas]')?.setAttribute('hidden', '');
  form.reset();
  feedbackForm.hidden = true;
  form.elements.id.value = turma?.id ?? '';
  form.elements.nome.value = turma?.nome ?? '';
  anoLetivoOriginal = turma?.ano_letivo ?? '';
  periodoAlterado = false;
  const lido = lerAnoLetivo(anoLetivoOriginal);
  preencherAnos(lido?.ano ?? null);
  campoTipo.value = lido?.tipo ?? '';
  atualizarCampoNumero();
  campoNumero.value = lido?.numero ?? '';
  if (turma?.ano_letivo && !lido) {
    ajudaPeriodo.textContent = `Gravado antes como “${turma.ano_letivo}”. Escolha o ano e o período para atualizar.`;
  }
  form.elements.descricao.value = turma?.descricao ?? '';
  form.elements.modo_erros.value = modosDeErro.get(turma?.id) ?? '';
  document.querySelector('[data-form-titulo]').textContent = turma ? 'Editar turma' : 'Nova turma';
  document.querySelector('[data-salvar-turma]').textContent = turma ? 'Salvar alterações' : 'Criar turma';
  form.hidden = false;
  form.elements.nome.focus();
}

function fecharFormulario() {
  form.hidden = true;
  form.reset();
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const dados = new FormData(form);
  const periodo = anoLetivoDoFormulario();
  // Editando sem mexer no ano/período: fica o que já estava gravado
  // (inclusive turmas de anos anteriores ou com o texto antigo).
  const editando = Boolean(dados.get('id'));
  const anoLetivo = editando && !periodoAlterado ? anoLetivoOriginal : montarAnoLetivo(periodo);
  const mudouAno = !editando || anoLetivo !== anoLetivoOriginal;
  const erroAno = mudouAno ? validarAnoLetivo(periodo) : null;
  if (erroAno) {
    feedbackForm.textContent = erroAno;
    feedbackForm.hidden = false;
    (periodo.tipo && erroAno.includes('número') ? campoNumero : campoAno).focus();
    return;
  }
  const campos = {
    nome: String(dados.get('nome') || '').trim(),
    ano_letivo: anoLetivo,
    descricao: String(dados.get('descricao') || '').trim(),
    modo_erros: String(dados.get('modo_erros') || '') || null,
  };
  if (campos.nome.length < 2) {
    feedbackForm.textContent = 'Informe o nome da turma.';
    feedbackForm.hidden = false;
    return;
  }
  const erroLimite = erroDeLimite(campos.nome, LIMITES.nomeTurma, 'O nome da turma') || erroDeLimite(campos.descricao, LIMITES.descricaoTurma, 'A descrição');
  if (erroLimite) {
    feedbackForm.textContent = erroLimite;
    feedbackForm.hidden = false;
    return;
  }

  const botao = form.querySelector('[data-salvar-turma]');
  botao.disabled = true;
  try {
    const id = dados.get('id');
    if (id) await atualizarTurma(Number(id), campos);
    else await criarTurma(campos);
    fecharFormulario();
    avisar(id ? 'Turma atualizada.' : 'Turma criada! Agora adicione os alunos em Alunos.');
    await carregarTurmas();
  } catch (erro) {
    feedbackForm.textContent = erro.message;
    feedbackForm.hidden = false;
  } finally {
    botao.disabled = false;
  }
});

async function carregarTurmas() {
  try {
    [turmasCarregadas, modosDeErro] = await Promise.all([listarMinhasTurmas(), modosDeErroDasTurmas()]);
  } catch (erro) {
    console.error('Falha ao carregar turmas:', erro);
    grid.innerHTML = '<article class="entity-card"><p>Não foi possível carregar as turmas.</p></article>';
    return;
  }
  const ativas = turmasCarregadas.filter((t) => t.status === 'ativa').length;

  document.querySelector('[data-resumo]').textContent = turmasCarregadas.length
    ? `${turmasCarregadas.length} turma${turmasCarregadas.length === 1 ? '' : 's'} (${ativas} ativa${ativas === 1 ? '' : 's'}). Compartilhe o código para os alunos entrarem.`
    : 'Crie sua primeira turma para começar.';

  if (!turmasCarregadas.length) {
    grid.innerHTML = '<article class="entity-card"><p>Nenhuma turma ainda. Clique em “+ Nova turma”.</p></article>';
    return;
  }

  grid.innerHTML = turmasCarregadas
    .map(
      (t) => `
      <article class="entity-card" data-turma="${t.id}">
        <div class="entity-head">
          <div><h2>${escapar(t.nome)}</h2><p>${escapar([t.ano_letivo, t.descricao].filter(Boolean).join(' · ') || 'Sem descrição')}</p></div>
          <span class="status${t.status === 'encerrada' ? ' closed' : ''}">${t.status === 'ativa' ? 'Ativa' : 'Encerrada'}</span>
        </div>
        <div class="entity-stats">
          <div><span>Alunos</span><strong>${t.alunos ?? 0}</strong></div>
          <div><span>Atividades</span><strong>${t.atividades ?? 0}</strong></div>

        </div>
        <div class="row-actions">
          <a class="button small" href="alunos.html?turma=${t.id}">Gerenciar alunos</a>
          <button type="button" class="button secondary small" data-acao="editar">Editar</button>
          <button type="button" class="button secondary small" data-acao="status">${t.status === 'ativa' ? 'Encerrar' : 'Reabrir'}</button>
          <button type="button" class="button ghost small" data-acao="excluir">Excluir</button>
        </div>
      </article>`
    )
    .join('');
}

grid.addEventListener('click', async (evento) => {
  const botao = evento.target.closest('[data-acao]');
  if (!botao) return;
  const turma = turmasCarregadas.find((t) => String(t.id) === botao.closest('[data-turma]')?.dataset.turma);
  if (!turma) return;

  try {
    switch (botao.dataset.acao) {
      case 'editar':
        abrirFormulario(turma);
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      case 'status': {
        const encerrar = turma.status === 'ativa';
        if (encerrar && !confirm('Encerrar a turma? Não será possível adicionar alunos nela. Os dados são mantidos.')) return;
        await atualizarTurma(turma.id, { status: encerrar ? 'encerrada' : 'ativa' });
        avisar(encerrar ? 'Turma encerrada.' : 'Turma reaberta.');
        break;
      }
      case 'excluir':
        if (!confirm(`Excluir a turma “${turma.nome}”? Esta ação não pode ser desfeita.`)) return;
        await excluirTurma(turma.id);
        avisar('Turma excluída.');
        break;
      default:
        return;
    }
    await carregarTurmas();
  } catch (erro) {
    avisar(erro.message, true);
  }
});

function avisar(mensagem, erro = false) {
  feedback.textContent = mensagem;
  feedback.hidden = false;
  feedback.classList.toggle('is-erro', erro);
}

function escapar(t) {
  const d = document.createElement('div');
  d.textContent = t ?? '';
  return d.innerHTML;
}
