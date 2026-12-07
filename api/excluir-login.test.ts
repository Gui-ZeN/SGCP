import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';

// Projeto, banco e conta de serviço falsos: a rota só fala com eles e com o Identity Toolkit.
const escopos: string[] = [];
vi.mock('./selecoes-do-dia.js', async (original) => ({
  ...(await original<typeof import('./selecoes-do-dia')>()),
  PROJETO: 'projeto-teste',
  BASE: 'https://fs.teste/documents',
  tokenDeAcesso: async (escopo = 'datastore') => { escopos.push(escopo); return `acesso-${escopo}`; },
}));
import handler from './excluir-login';
import { esquecerTokensFederados } from './_federacao';

const PROJ = 'projeto-teste';
const SA_PADRAO = 'sgpc-excluir-login@project-312a1a63-026e-4dfa-91c.iam.gserviceaccount.com';
let federacao: { conta: string; escopos: string[]; oidc: string }[];
let stsFalha: number | null;
const IDT = 'https://identitytoolkit.googleapis.com/v1/projects/projeto-teste/accounts:';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(corpo: Record<string, unknown>) {
  const c = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(corpo)}`;
  return `${c}.${crypto.createSign('RSA-SHA256').update(c).sign(privateKey, 'base64url')}`;
}
const sessao = (email: string, extra: Record<string, unknown> = {}) => `Bearer ${token({
  aud: PROJ, iss: `https://securetoken.google.com/${PROJ}`, sub: 'u1',
  exp: Math.floor(Date.now() / 1000) + 600, email, email_verified: true,
  firebase: { sign_in_provider: 'google.com' }, ...extra,
})}`;

const usuario = (campos: Record<string, string>) => ({ fields: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, { stringValue: v }])) });
let USUARIOS: Record<string, unknown>;
/** Contas no "Firebase Auth" falso, por e-mail. */
let CONTAS: Record<string, string[]>;
let apagadosNoAuth: string[];
let chamadasAuth: { url: string; auth: string; corpo: any }[];
let falharDeleteDe: string | null;

const original = globalThis.fetch;
beforeEach(() => {
  escopos.length = 0;
  esquecerTokensFederados();
  vi.stubEnv('GCP_WIF_AUDIENCE', '//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/vercel/providers/v');
  vi.stubEnv('VERCEL_OIDC_TOKEN', 'oidc-falso');
  vi.stubEnv('EXCLUIR_LOGIN_SA_EMAIL', '');
  federacao = [];
  stsFalha = null;
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  USUARIOS = {
    'admin@x.com': usuario({ role: 'Administrador' }),
    'coord@x.com': usuario({ role: 'Coordenador', unidade: 'colegio' }),
    'analista@x.com': usuario({ role: 'Analista', unidade: 'colegio' }),
    'viewer@x.com': usuario({ role: 'Visualizador' }),
    'admin-minusculo@x.com': usuario({ role: 'administrador' }),
    'ativo@x.com': usuario({ role: 'Analista', unidade: 'colegio' }),
  };
  CONTAS = { 'saiu@x.com': ['id-a', 'id-b'], 'ativo@x.com': ['id-ativo'], 'admin@x.com': ['id-admin'] };
  apagadosNoAuth = [];
  chamadasAuth = [];
  falharDeleteDe = null;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes('securetoken@system')) return Response.json({ k1: publicKey });
    if (u.startsWith('https://fs.teste/documents/usuarios/')) {
      const email = decodeURIComponent(u.split('/').pop()!);
      return USUARIOS[email] ? Response.json(USUARIOS[email]) : new Response('', { status: 404 });
    }
    if (u.startsWith('https://sts.googleapis.com/')) {
      if (stsFalha) return new Response('', { status: stsFalha });
      return Response.json({ access_token: 'federado-' + JSON.parse(String(init?.body)).subjectToken });
    }
    if (u.startsWith('https://iamcredentials.googleapis.com/')) {
      const conta = decodeURIComponent(u.split('/serviceAccounts/')[1].split(':')[0]);
      federacao.push({ conta, escopos: JSON.parse(String(init?.body)).scope, oidc: (init?.headers as Record<string, string>).Authorization });
      return Response.json({ accessToken: 'sa-token' });
    }
    if (u.startsWith(IDT)) {
      const corpo = JSON.parse(String(init?.body));
      chamadasAuth.push({ url: u, auth: (init?.headers as Record<string, string>).Authorization, corpo });
      if (u.endsWith(':lookup')) {
        const ids = corpo.email.flatMap((e: string) => CONTAS[e] || []);
        return Response.json(ids.length ? { kind: 'x', users: ids.map((localId: string) => ({ localId })) } : { kind: 'x' });
      }
      if (u.endsWith(':delete')) {
        if (corpo.localId === falharDeleteDe) return new Response('', { status: 500 });
        const dono = Object.keys(CONTAS).find(e => CONTAS[e].includes(corpo.localId));
        if (!dono) return Response.json({ error: { code: 400, message: 'USER_NOT_FOUND' } }, { status: 400 });
        CONTAS[dono] = CONTAS[dono].filter(id => id !== corpo.localId);
        apagadosNoAuth.push(corpo.localId);
        return Response.json({ kind: 'x' });
      }
    }
    throw new Error(`inesperado: ${u}`);
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = original; vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const resposta = () => {
  const r: any = { code: 0, body: null, headers: {} as Record<string, string> };
  r.status = (c: number) => { r.code = c; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.setHeader = (k: string, v: string) => { r.headers[k.toLowerCase()] = v; return r; };
  return r;
};
const pedir = async (authorization: string | undefined, body: unknown, method = 'POST', extra: Record<string, string> = {}) => {
  const r = resposta();
  await handler({ method, headers: { ...(authorization ? { authorization } : {}), ...extra }, body }, r);
  return r;
};

describe('excluir-login — quem pode', () => {
  it('GET: 405', async () => {
    expect((await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' }, 'GET')).code).toBe(405);
  });
  it('sem token, Basic ou Bearer vazio: 401, e o Auth não é tocado', async () => {
    for (const a of [undefined, 'Basic x', 'Bearer ']) expect((await pedir(a, { email: 'saiu@x.com' })).code).toBe(401);
    expect(chamadasAuth).toEqual([]);
  });
  it('token de outro provedor (password), mesmo de Admin verificado: 401', async () => {
    const r = await pedir(sessao('admin@x.com', { firebase: { sign_in_provider: 'password' } }), { email: 'saiu@x.com' });
    expect(r.code).toBe(401);
    expect(chamadasAuth).toEqual([]);
  });
  it('e-mail não confirmado ou assinatura adulterada: 401', async () => {
    expect((await pedir(sessao('admin@x.com', { email_verified: false }), { email: 'saiu@x.com' })).code).toBe(401);
    const [c, , s] = sessao('viewer@x.com').slice(7).split('.');
    const forjado = `Bearer ${c}.${b64({ aud: PROJ, iss: `https://securetoken.google.com/${PROJ}`, sub: 'u', exp: 9e9, email: 'admin@x.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } })}.${s}`;
    expect((await pedir(forjado, { email: 'saiu@x.com' })).code).toBe(401);
    expect(chamadasAuth).toEqual([]);
  });
  it('Analista, Visualizador, papel em minúscula e conta sem cadastro: 403, e o Auth não é tocado', async () => {
    for (const quem of ['analista@x.com', 'viewer@x.com', 'admin-minusculo@x.com', 'estranho@x.com']) {
      expect((await pedir(sessao(quem), { email: 'saiu@x.com' })).code).toBe(403);
    }
    expect(chamadasAuth).toEqual([]);
    expect(CONTAS['saiu@x.com']).toEqual(['id-a', 'id-b']);
  });
  it('recusa o próprio login (mesmo com maiúsculas e espaços): 400', async () => {
    const r = await pedir(sessao('admin@x.com'), { email: '  Admin@X.com ' });
    expect(r.code).toBe(400);
    expect(CONTAS['admin@x.com']).toEqual(['id-admin']);
  });
  it('corpo sem e-mail, e-mail inválido, com barra ou gigante: 400', async () => {
    for (const body of [undefined, {}, { email: 1 }, { email: 'sem-arroba' }, { email: 'a/b@x.com' }, { email: `${'a'.repeat(250)}@x.com` }, 'não é json']) {
      expect((await pedir(sessao('admin@x.com'), body)).code).toBe(400);
    }
    expect(chamadasAuth).toEqual([]);
  });
});

describe('excluir-login — o que apaga', () => {
  it('cadastro ainda existe: 409, e o login do ativo fica', async () => {
    const r = await pedir(sessao('admin@x.com'), { email: 'ativo@x.com' });
    expect(r.code).toBe(409);
    expect(chamadasAuth).toEqual([]);
    expect(CONTAS['ativo@x.com']).toEqual(['id-ativo']);
  });
  it('Admin: apaga TODAS as contas do e-mail e devolve quantas; lookup pelo e-mail em minúsculas', async () => {
    const r = await pedir(sessao('admin@x.com'), { email: ' Saiu@X.com ' });
    expect(r.code).toBe(200);
    expect(r.body).toEqual({ apagadas: 2 });
    expect(apagadosNoAuth).toEqual(['id-a', 'id-b']);
    expect(CONTAS['saiu@x.com']).toEqual([]);
    expect(chamadasAuth[0].corpo).toEqual({ email: ['saiu@x.com'] });
    expect(r.headers['cache-control']).toBe('no-store');
  });
  it('Coordenador também apaga (cadastro já excluído)', async () => {
    const r = await pedir(sessao('coord@x.com'), { email: 'saiu@x.com' });
    expect(r.body).toEqual({ apagadas: 2 });
  });
  it('corpo em texto JSON também é aceito', async () => {
    expect((await pedir(sessao('admin@x.com'), JSON.stringify({ email: 'saiu@x.com' }))).body).toEqual({ apagadas: 2 });
  });
  it('lookup vazio: 200 com 0, e nenhum delete', async () => {
    const r = await pedir(sessao('admin@x.com'), { email: 'nunca-entrou@x.com' });
    expect(r.code).toBe(200);
    expect(r.body).toEqual({ apagadas: 0 });
    expect(chamadasAuth.map(c => c.url)).toEqual([`${IDT}lookup`]);
  });
  it('credenciais separadas: a leitorvagas só lê o Firestore; o Auth vai com a sgpc-excluir-login federada (cloud-platform)', async () => {
    await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(escopos).toEqual(['datastore']);
    expect(federacao).toEqual([{ conta: SA_PADRAO, escopos: ['https://www.googleapis.com/auth/cloud-platform'], oidc: 'Bearer federado-oidc-falso' }]);
    expect(chamadasAuth.length).toBe(3);
    expect(chamadasAuth.every(c => c.auth === 'Bearer sa-token')).toBe(true);
  });
  it('EXCLUIR_LOGIN_SA_EMAIL troca a conta; o OIDC do cabeçalho vence o da variável', async () => {
    vi.stubEnv('EXCLUIR_LOGIN_SA_EMAIL', 'outra@p.iam.gserviceaccount.com');
    await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' }, 'POST', { 'x-vercel-oidc-token': 'oidc-do-cabecalho' });
    expect(federacao[0].conta).toBe('outra@p.iam.gserviceaccount.com');
    expect(federacao[0].oidc).toBe('Bearer federado-oidc-do-cabecalho');
  });
  it.each([
    ['sem GCP_WIF_AUDIENCE', 'GCP_WIF_AUDIENCE'],
    ['sem token OIDC (preview)', 'VERCEL_OIDC_TOKEN'],
  ])('%s: 503 "não configurada neste ambiente", e o Auth não é tocado', async (_, variavel) => {
    vi.stubEnv(variavel, '');
    const r = await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(r.code).toBe(503);
    expect(r.body).toEqual({ erro: 'exclusão de login não configurada neste ambiente' });
    expect(chamadasAuth).toEqual([]);
    expect(CONTAS['saiu@x.com']).toEqual(['id-a', 'id-b']);
  });
  it('STS recusa: 502, e o Auth não é tocado', async () => {
    stsFalha = 403;
    expect((await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' })).code).toBe(502);
    expect(chamadasAuth).toEqual([]);
  });
  it('trilha: quem pediu, hash do alvo e quantas apagou — sem o e-mail do alvo em log nenhum', async () => {
    await pedir(sessao('coord@x.com'), { email: 'Saiu@x.com' });
    const linhas = vi.mocked(console.info).mock.calls.map(a => a.join(' '));
    expect(linhas.length).toBe(1);
    const hash = crypto.createHash('sha256').update('saiu@x.com').digest('hex').slice(0, 16);
    expect(JSON.parse(linhas[0])).toEqual({ rota: 'excluir-login', quem: 'coord@x.com', alvo: hash, encontradas: 2, apagadas: 2, resultado: 'ok' });
    const tudo = [console.info, console.error, console.log].flatMap(f => vi.mocked(f).mock.calls.map(a => a.join(' '))).join('\n').toLowerCase();
    expect(tudo).not.toContain('saiu@x.com');
    expect(tudo).not.toContain('id-a');
  });
  it('repetir é seguro: a 2ª chamada devolve 0', async () => {
    expect((await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' })).body).toEqual({ apagadas: 2 });
    expect((await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' })).body).toEqual({ apagadas: 0 });
  });
  it('conta que sumiu entre o lookup e o delete (duplo clique) não é erro', async () => {
    const lookupAntigo = { users: [{ localId: 'id-a' }, { localId: 'ja-apagada' }] };
    const f = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) =>
      String(url).endsWith(':lookup') ? Response.json(lookupAntigo) : f(url, init)) as typeof fetch;
    const r = await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(r.code).toBe(200);
    expect(r.body).toEqual({ apagadas: 1 });
  });
  it('falha no meio: 502; a nova tentativa apaga só o que sobrou', async () => {
    falharDeleteDe = 'id-b';
    const r1 = await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(r1.code).toBe(502);
    expect(CONTAS['saiu@x.com']).toEqual(['id-b']);
    expect(JSON.parse(vi.mocked(console.info).mock.calls[0][0])).toMatchObject({ encontradas: 2, apagadas: 1, resultado: 'falhou' });
    falharDeleteDe = null;
    const r2 = await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(r2.body).toEqual({ apagadas: 1 });
    expect(CONTAS['saiu@x.com']).toEqual([]);
  });
  it('lookup recusado (ex.: sem permissão IAM): 502, e o log não traz o e-mail', async () => {
    const f = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL, init?: RequestInit) =>
      String(url).endsWith(':lookup') ? new Response('{"error":{"message":"PERMISSION_DENIED"}}', { status: 403 }) : f(url, init)) as typeof fetch;
    const r = await pedir(sessao('admin@x.com'), { email: 'saiu@x.com' });
    expect(r.code).toBe(502);
    const logado = vi.mocked(console.error).mock.calls.map(a => a.join(' ')).join('\n');
    expect(logado).not.toContain('saiu@x.com');
  });
});
