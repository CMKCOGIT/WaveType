// A documentação da API (docs/api, Swagger UI) precisa acompanhar o código:
// toda função do banco chamada pelo front-end deve estar descrita.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { globSync } from 'glob';
import { especificacao, especificacaoPara } from '../docs/api/openapi.js';

const RPCS_SO_INTERNAS = new Set(['sincronizar_conquistas', 'adicionar_aluno', 'adicionar_aluno_por_id', 'minha_conta_escolar']);

test('especificação OpenAPI 3 com servidor, segurança e operações', () => {
  assert.equal(especificacao.openapi, '3.0.3');
  assert.ok(especificacao.components.securitySchemes.apikey);
  assert.ok(especificacao.components.securitySchemes.bearerAuth);
  assert.ok(Object.keys(especificacao.paths).length >= 30);
  assert.equal(especificacaoPara('https://abc.supabase.co/').servers[0].url, 'https://abc.supabase.co');
});

test('toda RPC chamada pelo front-end está documentada', () => {
  const chamadas = new Set();
  for (const arquivo of globSync('js/**/*.js')) {
    for (const [, nome] of readFileSync(arquivo, 'utf8').matchAll(/\.rpc\('([a-z_]+)'/g)) chamadas.add(nome);
  }
  const faltando = [...chamadas].filter((nome) => !RPCS_SO_INTERNAS.has(nome) && !especificacao.paths[`/rest/v1/rpc/${nome}`]);
  assert.deepEqual(faltando, [], 'Descreva estas funções em docs/api/openapi.js');
});

test('toda referência a schema existe', () => {
  const texto = JSON.stringify(especificacao);
  const nomes = [...texto.matchAll(/#\/components\/schemas\/([A-Za-z]+)/g)].map((m) => m[1]);
  const faltando = [...new Set(nomes)].filter((n) => !especificacao.components.schemas[n]);
  assert.deepEqual(faltando, []);
});
