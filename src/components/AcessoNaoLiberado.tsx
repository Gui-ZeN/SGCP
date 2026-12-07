import React, { useEffect, useRef, useState } from 'react';
import { LogoSGPC } from './LogoSGPC';

/**
 * Logado com uma conta Google que não tem cadastro em `usuarios` (07/12/2026).
 * Antes a pessoa ficava presa no carregamento: toda leitura era negada.
 * Mesmo padrão visual da coluna de entrada do LoginPage.
 */
export const AcessoNaoLiberado: React.FC<{ email?: string | null; onSair: () => Promise<void> }> = ({ email, onSair }) => {
  const [saindo, setSaindo] = useState(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  // Leitor de tela anuncia a troca de tela (veio do carregamento).
  useEffect(() => { titulo.current?.focus(); }, []);

  const sair = async () => {
    if (saindo) return;
    setSaindo(true);
    try { await onSair(); } finally { setSaindo(false); }
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-12 bg-slate-50">
      <div className="w-full max-w-[400px]">
        <div className="flex items-center gap-3 mb-12">
          <LogoSGPC className="w-10 h-10" />
          <div className="leading-tight">
            <p className="text-sm font-bold text-slate-900">SGPC</p>
            <p className="text-xs font-medium text-slate-600">Sistema de Gestão de Pessoas Christus</p>
          </div>
        </div>

        <h1 ref={titulo} tabIndex={-1} className="text-[28px] leading-tight font-bold tracking-tight text-slate-900 outline-none">
          Seu acesso ao SGPC ainda não foi liberado
        </h1>
        <p className="mt-4 text-sm font-medium text-slate-600 leading-relaxed">
          Você entrou como{' '}
          <span className="font-semibold text-slate-900 break-all">{email || 'e-mail não informado'}</span>.
        </p>
        <p className="mt-2 text-sm font-medium text-slate-600 leading-relaxed">
          Peça à coordenação do RH para cadastrar este e-mail.
        </p>

        <button
          type="button"
          onClick={sair}
          disabled={saindo}
          aria-busy={saindo}
          className="mt-8 w-full inline-flex items-center justify-center px-4 py-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer transition-colors disabled:opacity-70 disabled:cursor-wait focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
        >
          {saindo ? 'Saindo…' : 'Sair e entrar com outra conta'}
        </button>

        <p className="mt-6 pt-6 border-t border-slate-200 text-xs font-medium text-slate-600 leading-relaxed">
          Se você usa mais de uma conta Google, confira se entrou com a do trabalho.
        </p>
      </div>
    </main>
  );
};
