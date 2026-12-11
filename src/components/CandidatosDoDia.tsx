/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Candidatos de UM dia de seleção — as abas nominais da planilha ("GERAL
 * 2026", "PEDAGÓGICO 2026") dentro do sistema. Os números do dia saem desta
 * lista (ver `numerosDoDia`): lançar aqui É confirmar a presença.
 */
import React, { useId, useMemo, useState } from 'react';
import type { Candidato, Selecao } from '../types';
import {
  RESULTADOS, CONTRATACOES, MOTIVOS_DESISTENCIA, MOTIVOS_NAO_CONTRATACAO, MEIOS_DE_CONTATO, numerosDoDia, naoContratadoDeFato, temMotivo,
  foiRemarcado, rotuloRemarcado, type ResultadoCandidato, type Contratacao,
} from '../utils/candidatos';
import { erroDaNovaData, brDeIso } from '../utils/remarcacao';
import { dataISOLocal } from '../utils/date';
import { Modal } from './ui/Modal';
import { X, Trash2, UserPlus } from 'lucide-react';
import { ListaDeNomes, nomesPreenchidos } from './ui/ListaDeNomes';
import { SeloBanco } from './banco/SeloBanco';
import { BotaoNaoChamar } from './banco/BotaoNaoChamar';

export type Dados = Pick<Candidato, 'nome' | 'resultado' | 'contratado' | 'motivo' | 'motivoNaoContratado' | 'observacao' | 'contatos' | 'remarcadoPara'>;

interface Props {
  selecao: Selecao;
  candidatos: Candidato[];
  onSalvar: (dados: Dados, id: string) => Promise<void>;
  onRegistrar: (nomes: string[]) => Promise<void>;
  /** Sem ele, "Remarcado" não aparece na lista de resultados. */
  onRemarcar?: (candidato: Candidato, dados: Dados) => Promise<void>;
  onRemover: (id: string) => Promise<void>;
  onFechar: () => void;
  confirmAction?: (titulo: string, mensagem: string, onConfirm: () => void | Promise<void>) => void;
}

const campo = 'w-full min-w-0 text-xs px-2 py-1.5 border border-slate-200 rounded-lg bg-white font-medium text-slate-800 outline-none focus:border-slate-800';

/**
 * O candidato inteiro com um campo trocado — é o que se grava. Campos
 * opcionais vão como '' e não undefined: undefined some da gravação e o valor
 * antigo fica. Motivo só existe para quem desistiu ou ficou "Sem interesse na
 * vaga"; o da não contratação, para quem está "Não contratado"; os contatos
 * tentados, para quem ficou "Sem retorno".
 */
export function comMudanca(c: Candidato, mudanca: Partial<Dados>): Dados {
  const d: Dados = {
    nome: c.nome, resultado: c.resultado, contratado: c.contratado || '',
    motivo: c.motivo || '', motivoNaoContratado: c.motivoNaoContratado || '', observacao: c.observacao || '',
    contatos: c.contatos || [], remarcadoPara: c.remarcadoPara || '', ...mudanca,
  };
  if (!temMotivo(d.resultado)) d.motivo = '';
  if (!naoContratadoDeFato(d)) d.motivoNaoContratado = '';
  if (d.resultado !== 'sem_retorno') d.contatos = [];
  if (!foiRemarcado(d.resultado)) d.remarcadoPara = '';
  return d;
}

export { temMotivo };

/**
 * O que a lista de resultados mostra: "Remarcado" só onde dá para remarcar,
 * e, para quem já está remarcado, "Remarcado para 18/12" no próprio select.
 */
export const opcoesDeResultado = (c: Pick<Candidato, 'resultado' | 'remarcadoPara'>, podeRemarcar: boolean) =>
  RESULTADOS
    .filter(r => !foiRemarcado(r.id) || podeRemarcar || foiRemarcado(c.resultado))
    .map(r => (foiRemarcado(r.id) ? { ...r, rotulo: rotuloRemarcado(foiRemarcado(c.resultado) ? c.remarcadoPara : '') } : r));

/** Os campos gravados no candidato do dia original ao remarcar. */
export const dadosDaRemarcacao = (c: Candidato, novaDataBR: string): Dados =>
  // Contratação vai junto para o dia novo: aqui ela não conta mais (11/12/2026).
  comMudanca(c, { resultado: 'remarcado', remarcadoPara: novaDataBR, contratado: '' });

/**
 * Pede a nova data do "Remarcado" (pedido do RH, 11/12/2026). Cancelar não
 * muda nada: o select de resultado é controlado e volta sozinho ao gravado.
 * Confirmar fecha na hora — a tela de carregamento cobre o resto e um 2º
 * clique não acha o botão.
 */
export function ModalRemarcar({ c, dataDoDia, aoFechar, aoConfirmar }: {
  c: Candidato; dataDoDia: string; aoFechar: () => void; aoConfirmar: (novaDataBR: string) => void;
}) {
  const [nova, setNova] = useState('');
  const idForm = useId();
  const idErro = useId();
  const hoje = dataISOLocal();
  const erro = nova ? erroDaNovaData(nova, dataDoDia, hoje) : null;
  const confirmar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nova || erro) return;
    aoFechar();
    aoConfirmar(brDeIso(nova));
  };
  return (
    <Modal titulo="Remarcar" antes={c.nome} uso="Remarcar candidato" largura="sm" aoFechar={aoFechar}
      rodape={<>
        <button type="button" className="btn" onClick={aoFechar}>Cancelar</button>
        <button type="submit" form={idForm} className="btn btn-primario" disabled={!nova || !!erro}>Remarcar</button>
      </>}>
      <form id={idForm} onSubmit={confirmar} className="space-y-3">
        <p className="text-[13px]" style={{ color: 'var(--tinta-2)' }}>
          Sai das contas de {dataDoDia} (não fica como ausente) e entra como convocado(a) na seleção desta vaga no novo dia.
          Se ainda não houver seleção nesse dia, ela é criada com os mesmos cargo, sede e responsáveis.
        </p>
        <label className="block"><span className="rotulo">Nova data</span>
          <input autoFocus type="date" className="campo w-full tabular-nums" value={nova} min={hoje} required
            aria-invalid={!!erro} aria-describedby={erro ? idErro : undefined} onChange={e => setNova(e.target.value)} />
        </label>
        <p id={idErro} aria-live="polite" className="text-[13px] font-semibold min-h-[1lh]" style={{ color: 'var(--atraso)' }}>{erro || ''}</p>
      </form>
    </Modal>
  );
}

/** Rótulo acessível do select de motivo — só o nome, como os demais. */
export const rotuloDoMotivo = (c: Pick<Candidato, 'resultado' | 'nome'>) =>
  c.resultado === 'sem_interesse' ? `Motivo da falta de interesse de ${c.nome}` : `Motivo da desistência de ${c.nome}`;

/**
 * Os meios de contato tentados com quem ficou "Sem retorno" (07/12/2026), na
 * célula que já existe — coluna nova faria a tabela rolar de lado. Não mexe
 * na observação: reescrevê-la apagaria o que o RH digitou.
 *
 * ⚠️ Estado local por cima do gravado: a gravação lê a lista antes de gravar
 * (App › salvarCandidatoAgora), e o 2º clique logo depois partia da lista
 * velha e desmarcava o 1º.
 */
export function ContatosTentados({ c, disabled, className = '', onChange }: {
  c: Candidato; disabled?: boolean; className?: string; onChange: (contatos: string[]) => void;
}) {
  const gravados = c.contatos || [];
  const chave = gravados.join('|');
  const [local, setLocal] = useState({ de: chave, v: gravados });
  if (c.resultado !== 'sem_retorno') return null;
  const marcados = local.de === chave ? local.v : gravados;
  const trocar = (m: string, sim: boolean) => {
    const v = MEIOS_DE_CONTATO.filter(x => (x === m ? sim : marcados.includes(x)));
    setLocal({ de: chave, v });
    onChange(v);
  };
  return (
    <div role="group" aria-label={`Contatos tentados com ${c.nome}`} className={`flex flex-wrap gap-x-2.5 ${className}`}>
      {MEIOS_DE_CONTATO.map(m => (
        <label key={m} className={`inline-flex items-center gap-1 min-h-6 text-xs font-medium text-slate-700 ${disabled ? '' : 'cursor-pointer'}`}>
          <input type="checkbox" className="w-4 h-4 shrink-0" style={{ accentColor: 'var(--tinta)' }} disabled={disabled}
            checked={marcados.includes(m)} onChange={e => trocar(m, e.target.checked)} />
          {m}
        </label>
      ))}
    </div>
  );
}

/**
 * O motivo da não contratação, logo abaixo da Contratação na MESMA célula —
 * coluna nova faria a tabela rolar de lado (regra de 08/10/2026).
 */
export function MotivoNaoContratado({ c, className, disabled, onChange }: {
  c: Candidato; className: string; disabled?: boolean; onChange: (motivo: string) => void;
}) {
  if (!naoContratadoDeFato(c)) return null; // desistiu: o motivo da desistência basta
  const m = c.motivoNaoContratado || '';
  return (
    <select aria-label={`Motivo da não contratação de ${c.nome}`} disabled={disabled} className={`${className} mt-1`} value={m} title={m || undefined}
      onChange={e => onChange(e.target.value)}>
      <option value="">Sem motivo informado</option>
      {MOTIVOS_NAO_CONTRATACAO.map(x => <option key={x} value={x}>{x}</option>)}
      {/* Motivo antigo fora da lista continua visível, não some. */}
      {m && !MOTIVOS_NAO_CONTRATACAO.includes(m) && <option value={m}>{m}</option>}
    </select>
  );
}

export const CandidatosDoDia: React.FC<Props> = ({ selecao, candidatos, onSalvar, onRegistrar, onRemarcar, onRemover, onFechar, confirmAction }) => {
  const [lista, setLista] = useState<string[]>(['']);
  const [registrando, setRegistrando] = useState(false);
  const [remarcando, setRemarcando] = useState<Candidato | null>(null);
  const nomes = nomesPreenchidos(lista);
  const n = useMemo(() => numerosDoDia(candidatos), [candidatos]);
  const pendentes = candidatos.filter(c => c.resultado === 'convocado').length;
  const remarcados = candidatos.filter(c => foiRemarcado(c.resultado)).length;

  const salvar = (c: Candidato, mudanca: Partial<Dados>) => onSalvar(comMudanca(c, mudanca), c.id);
  // "Remarcado" não grava daqui: primeiro pede a nova data.
  const trocarResultado = (c: Candidato, r: ResultadoCandidato) => {
    if (foiRemarcado(r)) setRemarcando(c);
    else salvar(c, { resultado: r });
  };

  const registrar = async () => {
    if (!nomes.length) return;
    setRegistrando(true);
    try {
      await onRegistrar(nomes);
      setLista(['']);
    } catch {
      // Recusado (o aviso já saiu): os nomes ficam na tela para corrigir.
    } finally {
      setRegistrando(false);
    }
  };

  const remover = (c: Candidato) => {
    const acao = () => onRemover(c.id);
    if (confirmAction) confirmAction('Remover candidato', `Remover ${c.nome} desta seleção?${selecao.numerosPelaLista ? ' Os números do dia são recalculados.' : ''}`, acao);
    else acao();
  };

  return (
    <section aria-labelledby="cand-titulo" className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="cand-titulo" className="text-sm font-bold text-slate-900">
            Candidatos · {selecao.cargo}
          </h3>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            {[selecao.sede, selecao.data, selecao.origem === 'pedagogico' ? 'Pedagógico' : 'Geral'].filter(Boolean).join(' · ')}
          </p>
        </div>
        <button onClick={onFechar} aria-label="Fechar candidatos"
          className="w-8 h-8 shrink-0 rounded-full border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-500 cursor-pointer">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {candidatos.length === 0 && selecao.convocados > 0 && (
        <p className="mt-3 text-[12.5px] font-semibold text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
          Este dia tem {selecao.convocados} convocado(s) lançado(s) sem nome. Ao registrar candidatos, os números do dia
          passam a ser calculados pela lista — registre todos os que foram chamados.
        </p>
      )}

      {candidatos.length > 0 && !selecao.numerosPelaLista && (
        <p className="mt-3 text-[12.5px] font-semibold text-slate-600 bg-slate-50 rounded-lg px-3 py-2">
          Nomes importados da planilha, para consulta. Os números deste dia continuam os da QUANTI
          ({selecao.convocados} convocados, {selecao.compareceram} compareceram) — corrigir um candidato aqui não os altera.
        </p>
      )}

      {candidatos.length > 0 && selecao.numerosPelaLista && (
        <p className="mt-3 text-xs font-semibold text-slate-700" role="status">
          {n.convocados} convocado(s) · {n.compareceram} compareceram · {n.ausentes} ausente(s) · {n.desistiram} desistiram · {n.contratados} contratado(s)
          {remarcados > 0 && <> · {remarcados} remarcado(s) para outro dia, fora destas contas</>}
          {pendentes > 0 && (
            <span className="block text-[12.5px] font-semibold text-amber-700 mt-0.5">
              {pendentes} sem resultado — o dia só entra nos números quando todos tiverem resultado.
            </span>
          )}
        </p>
      )}

      {candidatos.length > 0 && (
        // Sem rolagem de lado (regra de 08/10/2026): em tela estreita, cartão.
        <div className="mt-3">
          <table className="w-full text-xs tabela-empilha">
            <thead>
              <tr className="text-left text-[12px] font-bold text-slate-500 border-b border-slate-200">
                <th scope="col" className="py-2 pr-2 font-bold">Nome</th>
                <th scope="col" className="py-2 px-2 font-bold w-52">Resultado</th>
                <th scope="col" className="py-2 px-2 font-bold w-48">Motivo / contato</th>
                <th scope="col" className="py-2 px-2 font-bold w-36">Contratação</th>
                <th scope="col" className="py-2 px-2 font-bold">Observação</th>
                <th scope="col" className="py-2 pl-2 w-8"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {candidatos.map(c => (
                <tr key={c.id} className={c.resultado === 'convocado' ? 'bg-amber-50/40' : ''}>
                  <td className="py-1.5 pr-2 font-semibold text-slate-800">{c.nome}<SeloBanco nome={c.nome} telefone={c.telefone} excluir={c.id} /></td>
                  <td className="py-1.5 px-2" data-rotulo="Resultado">
                    <select aria-label={`Resultado de ${c.nome}`} className={campo} value={c.resultado}
                      onChange={e => trocarResultado(c, e.target.value as ResultadoCandidato)}>
                      {opcoesDeResultado(c, !!onRemarcar).map(r => <option key={r.id} value={r.id}>{r.rotulo}</option>)}
                    </select>
                  </td>
                  <td className="py-1.5 px-2" data-rotulo="Motivo / contato">
                    {c.resultado === 'sem_retorno' ? (
                      <ContatosTentados c={c} onChange={v => salvar(c, { contatos: v })} />
                    ) : temMotivo(c.resultado) ? (
                      <select aria-label={rotuloDoMotivo(c)} className={campo} value={c.motivo || ''}
                        onChange={e => salvar(c, { motivo: e.target.value })}>
                        <option value="">Sem motivo informado</option>
                        {MOTIVOS_DESISTENCIA.map(m => <option key={m} value={m}>{m}</option>)}
                        {/* Motivo antigo fora da lista continua visível, não some. */}
                        {c.motivo && !MOTIVOS_DESISTENCIA.includes(c.motivo) && <option value={c.motivo}>{c.motivo}</option>}
                      </select>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-1.5 px-2" data-rotulo="Contratação">
                    <select aria-label={`Contratação de ${c.nome}`} className={campo} value={c.contratado || ''}
                      onChange={e => salvar(c, { contratado: e.target.value as Contratacao })}>
                      {CONTRATACOES.map(o => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
                    </select>
                    <MotivoNaoContratado c={c} className={campo} onChange={m => salvar(c, { motivoNaoContratado: m })} />
                  </td>
                  <td className="py-1.5 px-2" data-rotulo="Observação">
                    <input aria-label={`Observação sobre ${c.nome}`} className={campo} defaultValue={c.observacao || ''} maxLength={300}
                      onBlur={e => { if (e.target.value.trim() !== (c.observacao || '')) salvar(c, { observacao: e.target.value.trim() }); }} />
                  </td>
                  <td className="py-1.5 pl-2">
                    <span className="flex items-center">
                    <BotaoNaoChamar nome={c.nome} telefone={c.telefone} />
                    <button onClick={() => remover(c)} aria-label={`Remover ${c.nome}`}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 pt-4 border-t border-slate-100">
        <span className="block text-[13px] font-semibold mb-1.5" style={{ color: 'var(--tinta)' }}>Adicionar candidatos</span>
        <ListaDeNomes nomes={lista} onChange={setLista} />
        <div className="flex items-center justify-between gap-3 mt-2">
          <p className="text-[12px] text-slate-500 font-medium">Entram como "Convocado"; o resultado é lançado depois, na lista.</p>
          <button onClick={registrar} disabled={registrando || !nomes.length}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-[12.5px] font-bold hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-default">
            <UserPlus className="w-3.5 h-3.5" />
            {registrando ? 'Adicionando...' : nomes.length > 1 ? `Adicionar ${nomes.length}` : 'Adicionar'}
          </button>
        </div>
      </div>

      {remarcando && onRemarcar && (
        <ModalRemarcar c={remarcando} dataDoDia={selecao.data} aoFechar={() => setRemarcando(null)}
          aoConfirmar={data => onRemarcar(remarcando, dadosDaRemarcacao(remarcando, data))} />
      )}
    </section>
  );
};
