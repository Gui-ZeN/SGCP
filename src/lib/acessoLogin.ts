/**
 * Decisões do login sem React (07/12/2026), para teste.
 *
 * Situação do PRÓPRIO cadastro em `usuarios/{email}`, lida logo após o login.
 * ⚠️ Pela regra do banco, quem NÃO tem cadastro não lê nem o próprio documento
 * (isAppUser exige o cadastro): o sinal real é `permission-denied`, não "não
 * existe". Os dois contam como sem cadastro. Qualquer outro erro (rede,
 * indisponível) NÃO é prova de falta de cadastro: continua carregando.
 */
export type SituacaoCadastro = 'carregando' | 'cadastrado' | 'sem-cadastro';

export function situacaoDaLeitura(r: { existe: boolean } | { erro: string }): SituacaoCadastro {
  if ('existe' in r) return r.existe ? 'cadastrado' : 'sem-cadastro';
  return r.erro === 'permission-denied' ? 'sem-cadastro' : 'carregando';
}

/** Logado com conta sem cadastro: mostra "acesso não liberado" em vez do carregamento eterno. */
export function mostrarAcessoNaoLiberado(p: { logado: boolean; firebase: boolean; cadastro: SituacaoCadastro }): boolean {
  return p.firebase && p.logado && p.cadastro === 'sem-cadastro';
}

/** Erros em que a conta Google não entra; o app tenta uma vez de novo com a sessão limpa. */
export const ERROS_DE_CONTA = [
  'auth/provider-already-linked',
  'auth/credential-already-in-use',
  'auth/account-exists-with-different-credential',
];

export const MENSAGEM_ERRO_DE_CONTA =
  'Não foi possível entrar com esta conta Google. Se este e-mail mudou de dono, avise o Administrador; se não, tente numa janela anônima.';

// O usuário final não deve ver código do Firebase.
const MENSAGEM_ERRO_LOGIN: Record<string, { texto: string; tipo: 'error' | 'warning' | 'info' }> = {
  'auth/popup-closed-by-user': { texto: 'O login foi cancelado — a janela do Google foi fechada antes de concluir.', tipo: 'warning' },
  'auth/cancelled-popup-request': { texto: 'Havia outra janela de login aberta. Clique em Entrar novamente.', tipo: 'info' },
  'auth/popup-blocked': { texto: 'O navegador bloqueou a janela de login. Libere os pop-ups para este site e tente de novo.', tipo: 'warning' },
  'auth/network-request-failed': { texto: 'Sem conexão com o servidor de login. Verifique a internet e tente novamente.', tipo: 'error' },
  'auth/unauthorized-domain': { texto: 'Este endereço não está autorizado no Firebase. Avise o time de BI.', tipo: 'error' },
  // Contas sem cadastro desativadas no Firebase Auth (07/12/2026).
  'auth/user-disabled': { texto: 'Esta conta foi desativada no SGPC. Se você precisa de acesso, fale com a coordenação do RH.', tipo: 'error' },
};

export function mensagemDeErroLogin(code: string): { texto: string; tipo: 'error' | 'warning' | 'info' } {
  if (ERROS_DE_CONTA.includes(code)) return { texto: MENSAGEM_ERRO_DE_CONTA, tipo: 'error' };
  return MENSAGEM_ERRO_LOGIN[code]
    ?? { texto: `Não foi possível entrar (${code || 'erro desconhecido'}). Tente novamente ou avise o time de BI.`, tipo: 'error' };
}
