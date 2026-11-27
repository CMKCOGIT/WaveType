// js/pages/professor-ranking.js
// Ranking da turma para o professor: o mesmo top 5 da tela do aluno, mas com
// os nomes (ranking_turma_professor, migração 22), e a classificação completa.
import { exigirPapel } from '../auth.js';
import { listarMinhasTurmas, rankingDaTurmaProfessor } from '../api/turmas.js';
import { htmlDoRankingComNomes } from '../ui/ranking-animais.js';

const select = document.querySelector('[data-select-turma]');
const area = document.querySelector('[data-ranking-area]');
const classificacao = document.querySelector('[data-classificacao]');
const CHAVE_TURMA = 'wavetype_ranking_turma_professor';

iniciar();

async function iniciar() {
  const perfil = await exigirPapel('professor');
  if (!perfil) return;

  let turmas = [];
  try {
    turmas = await listarMinhasTurmas();
  } catch (erro) {
    console.error(erro);
  }
  if (!turmas.length) {
    document.querySelector('[data-ranking-info]').textContent = 'Você ainda não tem turmas.';
    area.innerHTML = '<p class="ranking-vazio">Crie uma turma e adicione alunos para ver o ranking. <a href="turmas.html">Ir para turmas</a></p>';
    classificacao.innerHTML = '';
    return;
  }

  // Ativas primeiro; encerradas continuam consultáveis.
  turmas.sort((a, b) => (a.status === 'encerrada') - (b.status === 'encerrada'));
  select.innerHTML = turmas
    .map((t) => `<option value="${t.id}">${escapar(t.nome)}${t.status === 'encerrada' ? ' (encerrada)' : ''}</option>`)
    .join('');

  const pedida = new URLSearchParams(location.search).get('turma');
  let salva = null;
  try { salva = localStorage.getItem(CHAVE_TURMA); } catch { /* sem armazenamento */ }
  const inicial = [pedida, salva].find((id) => id && turmas.some((t) => String(t.id) === id));
  if (inicial) select.value = inicial;

  select.addEventListener('change', () => {
    try { localStorage.setItem(CHAVE_TURMA, select.value); } catch { /* sem armazenamento */ }
    const url = new URL(location.href);
    url.searchParams.set('turma', select.value);
    history.replaceState(null, '', url);
    carregar(turmas);
  });
  await carregar(turmas);
}

async function carregar(turmas) {
  const turma = turmas.find((t) => String(t.id) === select.value) ?? turmas[0];
  document.querySelector('[data-turma-nome]').textContent = turma.nome;
  area.innerHTML = '<p class="ranking-vazio">Carregando…</p>';
  classificacao.innerHTML = '';

  let linhas = [];
  try {
    linhas = await rankingDaTurmaProfessor(turma.id);
  } catch (erro) {
    area.innerHTML = `<p class="ranking-vazio">${escapar(erro.message)}</p>`;
    return;
  }

  const participantes = linhas[0]?.participantes ?? 0;
  const matriculados = Number(turma.alunos ?? 0);
  const semPontos = Math.max(0, matriculados - participantes);
  document.querySelector('[data-ranking-info]').textContent = participantes
    ? `${participantes} ${participantes === 1 ? 'aluno pontuou' : 'alunos pontuaram'} nesta turma${semPontos ? ` · ${semPontos} sem treinos concluídos` : ''}.`
    : 'Ninguém pontuou ainda nesta turma.';

  area.innerHTML = linhas.length
    ? htmlDoRankingComNomes(linhas, escapar)
    : '<p class="ranking-vazio">Ainda sem treinos concluídos nesta turma. O ranking aparece quando os alunos concluírem atividades ou lições da trilha.</p>';

  classificacao.innerHTML = linhas.length
    ? `<ol class="ranking-completo">${linhas
        .map(
          (l) => `<li class="${l.posicao <= 5 ? 'is-top' : ''}">
            <span class="ranking-completo-pos mono">${l.posicao}º</span>
            <span class="ranking-completo-nome"><strong>${escapar(l.nome)}</strong><small>${formatar(l.ppm)} WPM · ${formatar(l.precisao)}%</small></span>
            <span class="ranking-completo-pontos mono">${formatar(l.pontuacao)}</span>
          </li>`
        )
        .join('')}</ol>`
    : '<p class="ranking-vazio">Sem alunos pontuando ainda.</p>';
}

function formatar(v) {
  return Number(v ?? 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
}
function escapar(t) {
  const d = document.createElement('div');
  d.textContent = t ?? '';
  return d.innerHTML;
}
