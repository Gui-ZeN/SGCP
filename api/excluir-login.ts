/**
 * Apaga a conta de LOGIN (Firebase Auth) de quem foi excluído em
 * Admin › Usuários (07/12/2026).
 *
 * Por quê: o RH reaproveita e-mails (mesmo endereço, conta Google nova) e o
 * projeto está em "uma conta por e-mail": a pessoa nova não entrava até alguém
 * apagar a conta antiga no console. Apagar a conta também invalida os refresh
 * tokens — quem saiu não volta a entrar quando o e-mail for recadastrado.
 *
 * Fluxo: o app apaga o cadastro `usuarios/{email}` e DEPOIS chama esta rota.
 *
 * Travas:
 *  1. Token de sessão do SGPC verificado (`verificarIdToken`: assinatura,
 *     projeto, validade, e-mail confirmado, login pelo Google).
 *  2. Quem pede: cadastrado como Administrador ou Coordenador — os papéis que
 *     a regra de delete de `usuarios` aceita.
 *     ⚠️ DESVIO ACEITO da regra: a rota de excluir login aceita Coordenador
 *     para alvo sem cadastro de qualquer unidade: sem cadastro a conta não lê
 *     nada; apagar só obriga a entrar de novo (revisão de segurança
 *     07/12/2026). As condições da regra sobre o alvo (não é Administrador,
 *     é da unidade do Coordenador) leem o cadastro dele, que a trava 3 exige
 *     que já não exista.
 *     Também aceito: o 409 × 200 revela a quem é Admin/Coordenador se um
 *     e-mail tem cadastro, inclusive na outra unidade.
 *  3. Só apaga se `usuarios/{email}` JÁ NÃO EXISTE (409 se existe): a rota não
 *     derruba quem está ativo.
 *  4. Ninguém apaga o próprio login.
 *  5. Idempotente: conta que sumiu no meio (duplo clique, nova tentativa) não
 *     é erro; volta quantas ESTA chamada apagou. Falha no meio de várias
 *     contas: 502, e a nova tentativa acha só as que sobraram.
 *  6. Duas credenciais: a `leitorvagas` (GOOGLE_SERVICE_ACCOUNT_JSON) só lê o
 *     Firestore. O Auth é apagado pela conta SEM CHAVE `sgpc-excluir-login`,
 *     pela federação OIDC da Vercel (api/_federacao.ts), com o papel
 *     customizado `sgpcExcluirLogin` (firebaseauth.users.get + .delete). O
 *     provedor da federação só aceita production: fora dela, 503.
 *  7. Trilha no log do servidor: quem pediu, hash do e-mail alvo (SHA-256,
 *     16 hex) e quantas contas — nunca o e-mail alvo nem id de conta.
 */
import crypto from 'node:crypto';
import { tokenFederado } from './_federacao.js';
import { verificarIdToken } from './absenteismo.js';
import { BASE, PROJETO, campoTexto, tokenDeAcesso } from './selecoes-do-dia.js';

const PODEM = ['Administrador', 'Coordenador'];
const EMAIL = /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/;
const IDENTITY = `https://identitytoolkit.googleapis.com/v1/projects/${PROJETO}`;
const CONTA_PADRAO = 'sgpc-excluir-login@project-312a1a63-026e-4dfa-91c.iam.gserviceaccount.com';
// O IAM (papel customizado) é que limita o que a conta faz.
const ESCOPOS = ['https://www.googleapis.com/auth/cloud-platform'];

const hashDoAlvo = (email: string) => crypto.createHash('sha256').update(email).digest('hex').slice(0, 16);

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ erro: 'método não permitido' });

  const [tipo, token] = String(req.headers?.authorization || '').split(' ');
  if (tipo?.toLowerCase() !== 'bearer' || !token) return res.status(401).json({ erro: 'sem credencial' });

  let quem: string;
  try {
    quem = await verificarIdToken(token, PROJETO);
  } catch (e: any) {
    console.error('[excluir-login] token recusado', e?.message);
    return res.status(401).json({ erro: 'credencial recusada' });
  }

  let corpo: any = req.body;
  if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  const email = typeof corpo?.email === 'string' ? corpo.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !EMAIL.test(email)) return res.status(400).json({ erro: 'e-mail inválido' });
  if (email === quem) return res.status(400).json({ erro: 'não dá para apagar o próprio login' });

  try {
    const acesso = await tokenDeAcesso();
    const ler = (id: string) => fetch(`${BASE}/usuarios/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${acesso}` } });

    const rQuem = await ler(quem);
    if (rQuem.status === 404) return res.status(403).json({ erro: 'usuário sem cadastro no SGPC' });
    if (!rQuem.ok) throw new Error(`usuarios (quem pede): ${rQuem.status}`);
    if (!PODEM.includes(campoTexto(await rQuem.json(), 'role'))) return res.status(403).json({ erro: 'só Administrador ou Coordenador exclui usuários' });

    const rAlvo = await ler(email);
    if (rAlvo.ok) return res.status(409).json({ erro: 'o cadastro ainda existe: exclua o usuário antes' });
    if (rAlvo.status !== 404) throw new Error(`usuarios (alvo): ${rAlvo.status}`);
  } catch (e: any) {
    console.error('[excluir-login] não deu para conferir o cadastro', e?.message);
    return res.status(502).json({ erro: 'não deu para conferir o cadastro' });
  }

  const trilha = { rota: 'excluir-login', quem, alvo: hashDoAlvo(email), encontradas: 0, apagadas: 0 };
  try {
    const conta = process.env.EXCLUIR_LOGIN_SA_EMAIL?.trim() || CONTA_PADRAO;
    const acesso = await tokenFederado(req, conta, ESCOPOS);
    if (!acesso) return res.status(503).json({ erro: 'exclusão de login não configurada neste ambiente' });
    const chamar = (acao: string, dados: unknown) => fetch(`${IDENTITY}/accounts:${acao}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${acesso}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
    });

    const rBusca = await chamar('lookup', { email: [email] });
    if (!rBusca.ok) throw new Error(`lookup: ${rBusca.status}`);
    const ids: string[] = ((await rBusca.json())?.users || [])
      .map((u: any) => u?.localId)
      .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
    trilha.encontradas = ids.length;

    for (const localId of ids) {
      const r = await chamar('delete', { localId });
      if (r.ok) { trilha.apagadas++; continue; }
      // Já apagada por outra chamada (duplo clique): o efeito desejado existe.
      const motivo = r.status === 400 ? String((await r.json().catch(() => null))?.error?.message || '') : '';
      if (motivo.startsWith('USER_NOT_FOUND')) continue;
      throw new Error(`delete: ${r.status}${motivo ? ` ${motivo}` : ''}`);
    }
    console.info(JSON.stringify({ ...trilha, resultado: 'ok' }));
    return res.status(200).json({ apagadas: trilha.apagadas });
  } catch (e: any) {
    console.info(JSON.stringify({ ...trilha, resultado: 'falhou' }));
    console.error('[excluir-login] o Firebase Auth recusou', e?.message);
    return res.status(502).json({ erro: 'não deu para apagar o login' });
  }
}
