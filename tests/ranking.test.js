// Ranking da turma (js/ui/ranking-animais.js): versão com nomes do professor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iniciais, htmlDoRankingComNomes } from '../js/ui/ranking-animais.js';

const escapar = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const linha = (posicao, nome, extra = {}) => ({
  posicao, nome, pontuacao: 40 - posicao, ppm: 45.5, precisao: 92.3, treinos: 12, participantes: 7, ...extra,
});

test('iniciais: primeira e última palavra, ou as duas primeiras letras', () => {
  assert.equal(iniciais('Ana Clara Ribeiro'), 'AR');
  assert.equal(iniciais('  joão   vitor '), 'JV');
  assert.equal(iniciais('Igor'), 'IG');
  assert.equal(iniciais(''), '?');
});

test('mostra só o top 5, em ordem, com nomes e sem animais', () => {
  const linhas = [7, 3, 1, 6, 2, 5, 4].map((p) => linha(p, `Aluno ${p}`));
  const html = htmlDoRankingComNomes(linhas, escapar);
  const posicoes = [...html.matchAll(/posicao-(\d)/g)].map((m) => Number(m[1]));
  assert.deepEqual(posicoes, [1, 2, 3, 4, 5]);
  assert.match(html, /Aluno 1/);
  assert.doesNotMatch(html, /Aluno 6|Aluno 7/);
  assert.doesNotMatch(html, /Guepardo|Lebre|🐆/);
  assert.match(html, /45,5 WPM · 92,3% de precisão/);
  assert.match(html, /12 treinos contados/);
});

test('escapa o nome do aluno', () => {
  const html = htmlDoRankingComNomes([linha(1, '<b>Maria</b>', { treinos: 1 })], escapar);
  assert.match(html, /&lt;b&gt;Maria&lt;\/b&gt;/);
  assert.match(html, /1 treino contado/);
});

test('sem linhas, devolve vazio', () => {
  assert.equal(htmlDoRankingComNomes([], escapar), '');
});
