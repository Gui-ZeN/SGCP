/**
 * Token de uma conta de serviço SEM CHAVE, pela federação OIDC da Vercel
 * (OIDC da Vercel → STS do Google → iamcredentials:generateAccessToken).
 * Nasceu em api/anexos.ts (29/10/2026); separado em 07/12/2026 para a rota de
 * excluir login usar a mesma porta com outra conta.
 *
 * O `_` no nome é de propósito: a Vercel não transforma em função o arquivo
 * de api/ que começa com `_` (o plano Hobby aceita só 12).
 *
 * VARIÁVEIS: GCP_WIF_AUDIENCE (o provedor só aceita o ambiente production) e o
 * token OIDC (cabeçalho `x-vercel-oidc-token` ou VERCEL_OIDC_TOKEN).
 */

const cache = new Map<string, { token: string; ate: number }>();

/**
 * Token da `conta` com `escopos`, ou null quando a federação não está
 * configurada neste ambiente (cada rota responde o 503 dela). Falha de rede ou
 * recusa do Google estoura com `sts NNN` / `iamcredentials NNN`.
 */
export async function tokenFederado(req: any, conta: string, escopos: string[]): Promise<string | null> {
  const chave = `${conta}|${escopos.join(' ')}`;
  const guardado = cache.get(chave);
  if (guardado && guardado.ate > Date.now()) return guardado.token;
  const audiencia = process.env.GCP_WIF_AUDIENCE?.trim();
  const oidc = req?.headers?.['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
  if (!audiencia || !conta || !oidc) return null;

  const sts = await fetch('https://sts.googleapis.com/v1/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange', audience: audiencia,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectToken: oidc, subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
    }),
  });
  if (!sts.ok) throw new Error(`sts ${sts.status}`);
  const federado = (await sts.json()).access_token;
  const r = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(conta)}:generateAccessToken`, {
    method: 'POST', headers: { Authorization: `Bearer ${federado}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope: escopos, lifetime: '900s' }),
  });
  if (!r.ok) throw new Error(`iamcredentials ${r.status}`);
  const token = (await r.json()).accessToken as string;
  cache.set(chave, { token, ate: Date.now() + 10 * 60 * 1000 });
  return token;
}

/** Só para os testes. */
export const esquecerTokensFederados = () => { cache.clear(); };
