// docs/api/main.js — Swagger UI da API do WaveType.
// Tudo é empacotado pelo Vite (sem CDN nem script embutido), então a página
// funciona com a mesma política de segurança (CSP) do resto do site.
import SwaggerUIBundle from 'swagger-ui-dist/swagger-ui-es-bundle.js';
import 'swagger-ui-dist/swagger-ui.css';
import './api.css';
import { especificacaoPara } from './openapi.js';

const urlSupabase = import.meta.env.VITE_SUPABASE_URL || '';
const chaveAnon = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Mesma chave que o supabase-js usa para guardar a sessão neste navegador.
function tokenDaSessao() {
  try {
    const ref = new URL(urlSupabase).hostname.split('.')[0];
    const sessao = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) || 'null');
    return sessao?.access_token || '';
  } catch {
    return '';
  }
}

const ui = SwaggerUIBundle({
  spec: especificacaoPara(urlSupabase),
  domNode: document.getElementById('swagger-ui'),
  deepLinking: true,
  docExpansion: 'list',
  defaultModelsExpandDepth: 0,
  displayRequestDuration: true,
  tryItOutEnabled: false,
  persistAuthorization: false,
  // Toda chamada leva a chave pública; a sessão aberta no site é usada se
  // a pessoa não informar outro token em "Authorize".
  requestInterceptor: (requisicao) => {
    const cabecalhos = requisicao.headers;
    if (chaveAnon && !cabecalhos.apikey) cabecalhos.apikey = chaveAnon;
    if (!cabecalhos.Authorization) {
      const token = tokenDaSessao();
      if (token) cabecalhos.Authorization = `Bearer ${token}`;
    }
    return requisicao;
  },
  onComplete: () => {
    if (chaveAnon) ui.preauthorizeApiKey('apikey', chaveAnon);
  },
});
