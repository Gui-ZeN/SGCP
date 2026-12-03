import React from 'react';
import { MENSAGEM_NATAL, ASSINATURA_NATAL } from '../data/natal';

/**
 * Faixa de fim de ano no Início — mesmo desenho do Setembro Amarelo e do
 * Outubro Rosa: painel de papel com fio, um desenho como única cor própria e
 * o nome da época DEPOIS da frase (sem rótulo em caixa alta acima). Enfeite
 * sazonal: o admin liga/desliga no Painel Admin → Enfeites (liga sozinho de
 * 1º/12 a 6/1). O pinheiro é símbolo, não estado: o verde dele é o pinho
 * escuro da campanha, longe do verde de "feito" (ver swiss.css).
 */

const Pinheiro: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 32 40" className={className} aria-hidden fill="none">
    <polygon points="16.00,0.60 16.85,3.03 19.42,3.09 17.38,4.65 18.12,7.11 16.00,5.65 13.88,7.11 14.62,4.65 12.58,3.09 15.15,3.03"
      fill="#D4AF37" stroke="#A8841C" strokeWidth="0.8" strokeLinejoin="round" />
    <path d="M16 8.5 L10 16 H13.5 L7 24 H11 L4 32 H28 L21 24 H25 L18.5 16 H22 Z"
      fill="#2F6B52" stroke="#17463A" strokeWidth="1.2" strokeLinejoin="round" />
    <rect x="14" y="32" width="4" height="4.5" fill="#17463A" />
  </svg>
);

/** Árvore enfeitada do lado direito (pedido do Guilherme, 03/12): três camadas
 *  em degraus do pinho da campanha, estrela no dourado do selo do menu, sete
 *  bolinhas em vermelho apagado/dourado/branco-gelo. Parada, e some abaixo de
 *  640px (lá fica só o pinheiro pequeno da esquerda). */
const ArvoreEnfeitada: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 60 72" className={className} aria-hidden fill="none">
    <g stroke="#0F3328" strokeWidth="1" strokeLinejoin="round">
      <path d="M30 30 L5 58 Q30 62 55 58 Z" fill="#17463A" />
      <path d="M30 18 L11 43 Q30 47 49 43 Z" fill="#1F5A48" />
      <path d="M30 10 L17 28 Q30 31 43 28 Z" fill="#2A6A52" />
    </g>
    <rect x="26" y="59.5" width="8" height="9" fill="#6B4A2E" />
    <g stroke="#000" strokeOpacity="0.2" strokeWidth="0.6">
      <circle cx="23" cy="25" r="2.2" fill="#B8423A" />
      <circle cx="37" cy="24" r="2.2" fill="#E6C36A" />
      <circle cx="19" cy="40" r="2.2" fill="#F3EEE2" />
      <circle cx="41" cy="39" r="2.2" fill="#B8423A" />
      <circle cx="13" cy="54" r="2.2" fill="#E6C36A" />
      <circle cx="30" cy="51" r="2.2" fill="#B8423A" />
      <circle cx="46" cy="53" r="2.2" fill="#F3EEE2" />
    </g>
    <polygon points="30.00,0.80 31.35,4.54 35.33,4.67 32.19,7.11 33.29,10.93 30.00,8.70 26.71,10.93 27.81,7.11 24.67,4.67 28.65,4.54"
      fill="#E6C36A" stroke="#A8841C" strokeWidth="0.8" strokeLinejoin="round" />
  </svg>
);

export const Natal: React.FC = () => (
  <section aria-label="Boas festas" className="bg-white rounded-2xl border border-slate-200 flex items-center gap-4 px-5 py-4 md:px-6">
    <Pinheiro className="w-8 h-10 shrink-0" />
    <div className="min-w-0 flex-1">
      <p className="text-base md:text-lg font-bold text-slate-900 leading-snug [text-wrap:balance]">{MENSAGEM_NATAL}</p>
      <p className="mt-0.5 text-xs font-medium text-slate-500">{ASSINATURA_NATAL}</p>
    </div>
    {/* -my-3: a árvore (64px) ocupa só 40px no fluxo (a altura do pinheiro da
        esquerda) e usa o respiro da faixa — a faixa não cresce por causa dela. */}
    <ArvoreEnfeitada className="hidden sm:block w-[54px] h-16 shrink-0 -my-3 pointer-events-none" />
  </section>
);
