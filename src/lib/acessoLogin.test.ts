import { describe, it, expect } from 'vitest';
import { situacaoDaLeitura, mostrarAcessoNaoLiberado, mensagemDeErroLogin, MENSAGEM_ERRO_DE_CONTA, ERROS_DE_CONTA } from './acessoLogin';

describe('situacaoDaLeitura (o próprio cadastro em usuarios/{email})', () => {
  it('documento existe → cadastrado', () => {
    expect(situacaoDaLeitura({ existe: true })).toBe('cadastrado');
  });
  it('documento não existe → sem cadastro', () => {
    expect(situacaoDaLeitura({ existe: false })).toBe('sem-cadastro');
  });
  it('permission-denied (a regra nega o próprio doc a quem não tem cadastro) → sem cadastro', () => {
    expect(situacaoDaLeitura({ erro: 'permission-denied' })).toBe('sem-cadastro');
  });
  it('rede caída ou banco indisponível NÃO é prova de falta de cadastro', () => {
    expect(situacaoDaLeitura({ erro: 'unavailable' })).toBe('carregando');
    expect(situacaoDaLeitura({ erro: '' })).toBe('carregando');
  });
});

describe('mostrarAcessoNaoLiberado', () => {
  it('logado e sem cadastro → mostra', () => {
    expect(mostrarAcessoNaoLiberado({ logado: true, firebase: true, cadastro: 'sem-cadastro' })).toBe(true);
  });
  it('enquanto o próprio cadastro ainda carrega → não mostra (não pisca para quem tem cadastro)', () => {
    expect(mostrarAcessoNaoLiberado({ logado: true, firebase: true, cadastro: 'carregando' })).toBe(false);
  });
  it('com cadastro → não mostra', () => {
    expect(mostrarAcessoNaoLiberado({ logado: true, firebase: true, cadastro: 'cadastrado' })).toBe(false);
  });
  it('sem login, ou em modo demonstração → não mostra', () => {
    expect(mostrarAcessoNaoLiberado({ logado: false, firebase: true, cadastro: 'sem-cadastro' })).toBe(false);
    expect(mostrarAcessoNaoLiberado({ logado: true, firebase: false, cadastro: 'sem-cadastro' })).toBe(false);
  });
});

describe('mensagemDeErroLogin', () => {
  it('os três erros de conta dão a mesma mensagem, sem jargão', () => {
    for (const code of ['auth/credential-already-in-use', 'auth/provider-already-linked', 'auth/account-exists-with-different-credential']) {
      expect(ERROS_DE_CONTA).toContain(code);
      expect(mensagemDeErroLogin(code)).toEqual({ texto: MENSAGEM_ERRO_DE_CONTA, tipo: 'error' });
    }
    expect(MENSAGEM_ERRO_DE_CONTA).not.toMatch(/sessão antiga|auth\//);
  });
  it('códigos conhecidos mantêm as mensagens de antes', () => {
    expect(mensagemDeErroLogin('auth/popup-closed-by-user').tipo).toBe('warning');
    expect(mensagemDeErroLogin('auth/popup-blocked').texto).toMatch(/pop-ups/);
  });
  it('conta desativada no Firebase Auth → mensagem própria, sem nova tentativa', () => {
    expect(mensagemDeErroLogin('auth/user-disabled')).toEqual({
      texto: 'Esta conta foi desativada no SGPC. Se você precisa de acesso, fale com a coordenação do RH.', tipo: 'error',
    });
    expect(ERROS_DE_CONTA).not.toContain('auth/user-disabled');
  });
  it('código desconhecido mostra o código para o suporte', () => {
    expect(mensagemDeErroLogin('auth/xyz').texto).toContain('auth/xyz');
    expect(mensagemDeErroLogin('').texto).toContain('erro desconhecido');
  });
});
