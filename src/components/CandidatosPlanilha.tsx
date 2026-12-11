/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Os candidatos numa lista corrida — a aba nominal da planilha ("GERAL 2026",
 * "PEDAGÓGICO 2026") no sistema, com as MESMAS colunas na mesma ordem:
 *   DATA | NOME | CARGO | SEDE | SETOR | GESTOR | RH | TESTE/ENTREVISTA |
 *   CONTRATADO | MOTIVO DA DESISTÊNCIA/OBSERVAÇÕES
 * (a aba pedagógica não tem SETOR nem CONTRATADO — somem com o filtro).
 *
 * Diferença de propósito: data, cargo, sede, setor, gestor e RH vêm da
 * SELEÇÃO da pessoa, não são redigitados a cada nome — na planilha, cada linha
 * repetia os seis, e é daí que vinham "Auxiliar de cantina" e "Auxiliar de
 * Cantina" no mesmo dia. Resultado, contratação e observação se editam na
 * própria linha, como numa planilha.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Candidato, Selecao } from '../types';
import type { Sede } from '../hooks/useMetadata';
import { CONTRATACOES, MOTIVOS_DESISTENCIA, foiRemarcado, type ResultadoCandidato, type Contratacao } from '../utils/candidatos';
import { anoMes, siglaDaSede } from '../utils/filtroIndicadores';
import { normalizarNome } from '../utils/catalogo';
import { comMudanca, MotivoNaoContratado, ContatosTentados, temMotivo, rotuloDoMotivo, opcoesDeResultado, dadosDaRemarcacao, ModalRemarcar, type Dados } from './CandidatosDoDia';
import { ListaDeNomes, nomesPreenchidos } from './ui/ListaDeNomes';
import { SeloBanco } from './banco/SeloBanco';
import { separarTelefone } from '../utils/bancoCandidatos';
import { BotaoNaoChamar } from './banco/BotaoNaoChamar';

/** Ajusta a altura do campo ao texto (sem barra de rolagem dentro da célula). */
const crescer = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
};
import { Trash2, UserPlus } from 'lucide-react';

interface Props {
  /** As seleções já filtradas (período, sede, planilha). */
  selecoes: Selecao[];
  busca: string;
  candidatos: Candidato[];
  sedes: Sede[];
  /** Pedagógico não tem SETOR nem CONTRATADO na planilha. */
  soPedagogico: boolean;
  onSalvar?: (selecao: Selecao, dados: Dados, id?: string) => Promise<void>;
  onRegistrar?: (selecao: Selecao, nomes: string[]) => Promise<void>;
  /** Sem ele, "Remarcado" não aparece na lista de resultados (11/12/2026). */
  onRemarcar?: (selecao: Selecao, candidato: Candidato, dados: Dados) => Promise<void>;
  onRemover?: (selecao: Selecao, id: string) => Promise<void>;
  onNovaSelecao?: () => void;
  confirmAction?: (titulo: string, mensagem: string, onConfirm: () => void | Promise<void>) => void;
}

const ordem = (d: string) => { const am = anoMes(d); return am ? am[0] * 10000 + am[1] * 100 + Number(d.slice(0, 2)) : 0; };
const celula = 'celula-planilha w-full min-w-0 text-xs px-2 py-1 border rounded bg-transparent font-medium text-slate-800 outline-none disabled:cursor-default';
const th = 'px-2.5 py-2 text-left text-[12.5px] font-bold text-slate-600 bg-slate-50 whitespace-nowrap border-r border-slate-200 last:border-r-0';
// Linha de grade entre colunas, como no Excel.
const td = 'border-r border-slate-100 last:border-r-0';
/**
 * ⚠️ Quantas linhas desenhar de uma vez. Sem limite, "Candidatos" sem um dia
 * escolhido desenhava o ano inteiro: com 2.400 pessoas eram 5.160 listas de
 * opções e 6 s de tela parada a cada troca (relato do RH em 09/10/2026).
 * Mostra as mais recentes (embaixo, onde se digita); o resto vem por botão.
 * A busca continua olhando TODAS.
 */
const LOTE = 150;

export const CandidatosPlanilha: React.FC<Props> = ({
  selecoes, busca, candidatos, sedes, soPedagogico, onSalvar, onRegistrar, onRemarcar, onRemover, onNovaSelecao, confirmAction,
}) => {
  const editavel = !!onSalvar;
  const porId = useMemo(() => new Map(selecoes.map(s => [s.id, s])), [selecoes]);

  // Cronológica, como a planilha: a mais recente embaixo.
  const linhas = useMemo(() => {
    const q = normalizarNome(busca);
    return candidatos
      .map(c => ({ c, s: porId.get(c.selecaoId) }))
      .filter((x): x is { c: Candidato; s: Selecao } => !!x.s)
      .filter(({ c, s }) => !q || normalizarNome([c.nome, s.cargo, s.setor, s.gestor, s.responsavel].join(' ')).includes(q))
      .sort((a, b) => ordem(a.s.data) - ordem(b.s.data) || a.s.cargo.localeCompare(b.s.cargo, 'pt-BR') || a.c.nome.localeCompare(b.c.nome, 'pt-BR'));
  }, [candidatos, porId, busca]);

  // Busca nova começa do lote inicial (sem efeito: um setState em efeito
  // redesenhava a lista inteira de novo logo depois de montar).
  const [lote, setLote] = useState({ busca, n: LOTE });
  const quantas = lote.busca === busca ? lote.n : LOTE;
  const ocultas = Math.max(0, linhas.length - quantas);
  const visiveis = ocultas ? linhas.slice(ocultas) : linhas;

  // Abre rolada até o fim — onde estão as seleções mais recentes.
  const rolagem = useRef<HTMLDivElement>(null);
  const [rolouInicio, setRolouInicio] = useState(false);
  useEffect(() => {
    if (!rolouInicio && linhas.length && rolagem.current) {
      rolagem.current.scrollTop = rolagem.current.scrollHeight;
      setRolouInicio(true);
    }
  }, [linhas.length, rolouInicio]);

  // ── adicionar ──
  const opcoesSelecao = useMemo(() => [...selecoes].sort((a, b) => ordem(b.data) - ordem(a.data)), [selecoes]);
  // Filtrada numa seleção só (veio do clique na aba Seleções): ela já vem
  // escolhida — é só colar os nomes.
  const [selId, setSelId] = useState(() => (selecoes.length === 1 ? selecoes[0].id : ''));
  const [lista, setLista] = useState<string[]>(['']);
  const [adicionando, setAdicionando] = useState(false);
  const nomes = nomesPreenchidos(lista);
  const adicionar = async () => {
    const s = porId.get(selId);
    if (!s || !nomes.length || !onRegistrar) return;
    setAdicionando(true);
    try {
      await onRegistrar(s, nomes);
      setLista(['']);
      requestAnimationFrame(() => { if (rolagem.current) rolagem.current.scrollTop = rolagem.current.scrollHeight; });
    } catch {
      // Recusado (o aviso já saiu): os nomes ficam na tela para corrigir.
    } finally { setAdicionando(false); }
  };

  const salvar = (s: Selecao, c: Candidato, m: Partial<Dados>) => onSalvar?.(s, comMudanca(c, m), c.id);
  // "Remarcado" não grava daqui: primeiro pede a nova data (11/12/2026).
  const [remarcando, setRemarcando] = useState<{ s: Selecao; c: Candidato } | null>(null);
  const trocarResultado = (s: Selecao, c: Candidato, r: ResultadoCandidato) => {
    if (foiRemarcado(r)) setRemarcando({ s, c });
    else salvar(s, c, { resultado: r });
  };
  const remover = (s: Selecao, c: Candidato) => {
    if (!onRemover) return;
    const acao = () => onRemover(s, c.id);
    if (confirmAction) confirmAction('Remover candidato', `Remover ${c.nome} da seleção de ${s.cargo} (${s.data})?`, acao);
    else acao();
  };

  const umaSelecao = selecoes.length === 1;
  // Dia com números digitados e nenhum nome: o 1º nome troca os números pelos
  // da lista (App › recalcularSelecao). Mesmo aviso de CandidatosDoDia.
  const escolhida = porId.get(selId);
  // Com números pela lista os nomes existem, só podem não ter carregado ainda.
  const semNomes = !!escolhida && escolhida.convocados > 0 && !escolhida.numerosPelaLista && !candidatos.some(c => c.selecaoId === escolhida.id);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden" aria-label="Candidatos">
      {/* Adicionar vem ANTES da lista (04/11/2026): embaixo, numa seleção longa, exigia rolar até o fim. */}
      {onRegistrar && (
        <div className="border-b border-slate-200 bg-slate-50 p-4">
          {semNomes && (
            <p className="mb-3 text-[12.5px] font-semibold text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
              Este dia tem {escolhida!.convocados} convocado(s) lançado(s) sem nome. Ao registrar candidatos, os números do dia
              passam a ser calculados pela lista — registre todos os que foram chamados.
            </p>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,320px)_1fr_auto] gap-3 items-start">
            <label className="block">
              <span className="block text-[12.5px] font-semibold text-slate-600 mb-1">Seleção do dia</span>
              <select className="w-full text-sm px-3 py-2 border border-slate-200 rounded-lg bg-white font-medium text-slate-800 outline-none focus:border-slate-800"
                value={selId} onChange={e => setSelId(e.target.value)}>
                <option value="">Escolha a seleção…</option>
                {opcoesSelecao.map(s => (
                  <option key={s.id} value={s.id}>{s.data} · {s.cargo} · {siglaDaSede(sedes, s.sede) || 'sem sede'}</option>
                ))}
              </select>
              {onNovaSelecao && (
                <button type="button" onClick={onNovaSelecao} className="mt-1 text-[12.5px] font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer">
                  A seleção ainda não existe? Crie antes
                </button>
              )}
            </label>
            <div>
              <span className="block text-[12.5px] font-semibold text-slate-600 mb-1">Nomes</span>
              <ListaDeNomes nomes={lista} onChange={setLista} />
            </div>
            <button onClick={adicionar} disabled={adicionando || !selId || !nomes.length}
              className="lg:mt-[22px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-default">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              {adicionando ? 'Adicionando…' : nomes.length > 1 ? `Adicionar ${nomes.length}` : 'Adicionar'}
            </button>
          </div>
        </div>
      )}

      {linhas.length === 0 ? (
        <p className="text-sm font-medium text-slate-500 text-center py-12">
          Nenhum candidato com esses filtros{editavel ? ' — adicione acima, escolhendo a seleção do dia.' : '.'}
        </p>
      ) : (
        // Sem rolagem de lado (regra de 08/10/2026): data, cargo, sede, setor,
        // gestor e RH viram UMA coluna ("Seleção", em duas linhas) — e ela some
        // quando a lista é de uma seleção só, que já está no cartão de cima.
        <div ref={rolagem} className="overflow-y-auto max-h-[68vh]">
          <table className="w-full text-xs border-collapse tabela-empilha">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-slate-200">
                <th scope="col" className={th}>Nome</th>
                {!umaSelecao && <th scope="col" className={th}>Seleção</th>}
                {/* w-52: "Remarcado para 15/12" inteiro no select (auditoria de 11/12/2026; w-44 cortava). */}
                <th scope="col" className={`${th} w-52`}>{soPedagogico ? 'Teste' : 'Teste / entrevista'}</th>
                {!soPedagogico && <th scope="col" className={`${th} w-32`}>Contratado</th>}
                <th scope="col" className={th}>{soPedagogico ? 'Observações' : 'Desistência / observações'}</th>
                {onRemover && <th scope="col" className={`${th} w-16`}><span className="sr-only">Não chamar / remover</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ocultas > 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-2.5 text-center">
                    <button type="button" className="btn btn-sm" onClick={() => setLote({ busca, n: quantas + LOTE * 2 })}>
                      Mostrar {Math.min(ocultas, LOTE * 2)} anteriores
                    </button>
                    <span className="ml-3 text-[12.5px]" style={{ color: 'var(--tinta-3)' }}>
                      mostrando as {visiveis.length} mais recentes de {linhas.length} · a busca procura em todas
                    </span>
                  </td>
                </tr>
              )}
              {visiveis.map(({ c, s }) => (
                <tr key={c.id} className={c.resultado === 'convocado' ? 'bg-amber-50/40' : ''}>
                  <td className={`${td} px-1 py-0.5 min-w-[170px]`} data-rotulo="Nome">
                    {editavel ? (
                      <input aria-label={`Nome (${c.nome})`} className={`${celula} font-semibold`} defaultValue={c.nome} maxLength={150}
                        onBlur={e => {
                          // "Maria – (85) 9…" editado aqui também separa o telefone, como na inclusão.
                          const { nome: v, telefone } = separarTelefone(e.target.value);
                          if (v && (v !== c.nome || (telefone && telefone !== c.telefone))) salvar(s, c, { nome: v, ...(telefone ? { telefone } : {}) });
                        }} />
                    ) : <span className="px-2 font-semibold text-slate-800">{c.nome}</span>}
                    <SeloBanco nome={c.nome} telefone={c.telefone} excluir={c.id} />
                  </td>
                  {!umaSelecao && (
                    <td className={`${td} px-2.5 py-1`} data-rotulo="Seleção">
                      <span className="min-w-0">
                        <span className="block font-semibold text-slate-800 truncate max-w-[260px]" title={s.cargo}>{s.data} · {s.cargo}</span>
                        <span className="block text-[11.5px] text-slate-500 truncate max-w-[260px]">
                          {[siglaDaSede(sedes, s.sede), !soPedagogico && s.setor, s.gestor && `gestor ${s.gestor}`, s.responsavel && `RH ${s.responsavel}`].filter(Boolean).join(' · ') || 'sem sede'}
                        </span>
                      </span>
                    </td>
                  )}
                  <td className={`${td} px-1 py-0.5`} data-rotulo={soPedagogico ? 'Teste' : 'Teste / entrevista'}>
                    <select aria-label={`Resultado de ${c.nome}`} disabled={!editavel} className={celula} value={c.resultado}
                      onChange={e => trocarResultado(s, c, e.target.value as ResultadoCandidato)}>
                      {opcoesDeResultado(c, !!onRemarcar).map(r => <option key={r.id} value={r.id}>{r.id === 'convocado' ? '—' : r.rotulo}</option>)}
                    </select>
                  </td>
                  {!soPedagogico && (
                    <td className={`${td} px-1 py-0.5`} data-rotulo="Contratado">
                      <select aria-label={`Contratado: ${c.nome}`} disabled={!editavel} className={celula} value={c.contratado || ''}
                        onChange={e => salvar(s, c, { contratado: e.target.value as Contratacao })}>
                        {CONTRATACOES.map(o => <option key={o.id} value={o.id}>{o.id === 'sim' ? 'Sim' : o.rotulo}</option>)}
                      </select>
                      <MotivoNaoContratado c={c} className={celula} disabled={!editavel} onChange={m => salvar(s, c, { motivoNaoContratado: m })} />
                    </td>
                  )}
                  <td className={`${td} px-1 py-0.5`} data-rotulo="Observações">
                    {/* Um bloco só: no cartão (tela estreita) a célula é flex, e os contatos espremiam a observação. */}
                    <div className="w-full min-w-0">
                    <ContatosTentados c={c} disabled={!editavel} className="px-1" onChange={v => salvar(s, c, { contatos: v })} />
                    <div className="flex gap-1 w-full min-w-0">
                      {temMotivo(c.resultado) && (
                        <select aria-label={rotuloDoMotivo(c)} disabled={!editavel} className={`${celula} max-w-[170px]`} value={c.motivo || ''}
                          onChange={e => salvar(s, c, { motivo: e.target.value })}>
                          <option value="">Motivo…</option>
                          {MOTIVOS_DESISTENCIA.map(m => <option key={m} value={m}>{m}</option>)}
                          {c.motivo && !MOTIVOS_DESISTENCIA.includes(c.motivo) && <option value={c.motivo}>{c.motivo}</option>}
                        </select>
                      )}
                      {/* Campo que cresce com o texto: num input de uma linha a
                          observação comprida sumia no meio (pedido de 16/10/2026). */}
                      <textarea aria-label={`Observação sobre ${c.nome}`} disabled={!editavel} className={`${celula} min-w-0 campo-cresce`} rows={1} defaultValue={c.observacao || ''} maxLength={300}
                        ref={crescer} onInput={e => crescer(e.currentTarget)}
                        onBlur={e => { const v = e.target.value.trim(); if (v !== (c.observacao || '')) salvar(s, c, { observacao: v }); }} />
                    </div>
                    </div>
                  </td>
                  {onRemover && (
                    <td className={`${td} px-1 py-0.5`}>
                      <span className="flex items-center">
                      <BotaoNaoChamar nome={c.nome} telefone={c.telefone} />
                      <button onClick={() => remover(s, c)} aria-label={`Remover ${c.nome}`}
                        className="w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {remarcando && onRemarcar && (
        <ModalRemarcar c={remarcando.c} dataDoDia={remarcando.s.data} aoFechar={() => setRemarcando(null)}
          aoConfirmar={data => onRemarcar(remarcando.s, remarcando.c, dadosDaRemarcacao(remarcando.c, data))} />
      )}
    </section>
  );
};
