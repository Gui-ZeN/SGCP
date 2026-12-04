/**
 * Admin › Uso (18/11/2026): o registro de uso por pessoa num dia — tempo em
 * cada tela, cliques, erros, alarmes de loop e as consultas que mais leram.
 * Só o Administrador lê (regra de /uso). Lê o dia escolhido, por pedido, com
 * teto: a tela que acha o loop não pode virar o próximo.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { db, isFirebaseEnabled, collection, getDocs, query, where, orderBy, limit } from '../lib/firebase';
import { resumirUso, type LoteDeUso, type UsoDaPessoa } from '../utils/usoResumo';
import { dataISOLocal } from '../utils/date';
import type { Usuario } from '../hooks/useMetadata';

const TETO_LOTES = 3000;
const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const duracao = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
};
const milhar = (n: number) => n.toLocaleString('pt-BR');

const NOME_DO_EVENTO: Record<string, string> = {
  inicio: 'Entrou', tela: 'Tela', clique: 'Clicou', escolha: 'Escolheu', janela: 'Janela', oculta: 'Aba em segundo plano', visivel: 'Voltou à aba', erro: 'Erro', alarme: 'Loop de leitura',
};

export const AdminUsoTab: React.FC<{ usuarios: Usuario[] }> = ({ usuarios }) => {
  const [dia, setDia] = useState(dataISOLocal());
  const [lotes, setLotes] = useState<LoteDeUso[] | null>(null);
  const [erro, setErro] = useState('');
  const [aberta, setAberta] = useState<string | null>(null);

  useEffect(() => {
    if (!isFirebaseEnabled || !db) { setLotes([]); return; }
    let vivo = true;
    setLotes(null); setErro(''); setAberta(null);
    const [a, m, d] = dia.split('-').map(Number);
    const ini = new Date(a, m - 1, d).getTime(), fim = ini + 864e5;
    // Do mais recente para trás: batendo no teto, some a manhã, não a tarde de hoje.
    getDocs(query(collection(db, 'uso'), where('de', '>=', ini), where('de', '<', fim), orderBy('de', 'desc'), limit(TETO_LOTES)))
      .then((snap: any) => { if (vivo) { const l: LoteDeUso[] = []; snap.forEach((x: any) => l.push(x.data())); setLotes(l); } })
      .catch((e: any) => { if (vivo) { setErro(e?.code === 'permission-denied' ? 'Só o Administrador vê o registro de uso.' : 'Não deu para ler o registro de uso.'); setLotes([]); } });
    return () => { vivo = false; };
  }, [dia]);

  const pessoas = useMemo(() => resumirUso(lotes || []), [lotes]);
  const nomeDe = (email: string) => usuarios.find(u => (u.email || '').toLowerCase() === email.toLowerCase())?.nome || email;
  const pessoa = pessoas.find(p => p.email === aberta);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold tracking-tight" style={{ color: 'var(--tinta)' }}>Registro de uso</h3>
          <p className="text-[13px]" style={{ color: 'var(--tinta-2)' }}>
            Por pessoa: telas e o tempo em cada uma, cliques, erros e as leituras do banco. Nada do que se digita é guardado; apaga sozinho em 90 dias.
          </p>
        </div>
        <label className="block"><span className="rotulo">Dia</span>
          <input type="date" className="campo" value={dia} max={dataISOLocal()} onChange={e => e.target.value && setDia(e.target.value)} />
        </label>
      </div>

      {erro && <p role="alert" className="etiqueta etiqueta-atraso" style={{ whiteSpace: 'normal' }}>{erro}</p>}
      {lotes === null && <p className="text-[13px]" style={{ color: 'var(--tinta-3)' }}>Carregando…</p>}
      {lotes && !pessoas.length && !erro && <p className="text-[13px]" style={{ color: 'var(--tinta-3)' }}>Ninguém usou o sistema neste dia (ou o registro ainda não estava ligado).</p>}
      {lotes && lotes.length >= TETO_LOTES && <p className="text-[13px]" style={{ color: 'var(--atraso)' }}>Mostrando os últimos {milhar(TETO_LOTES)} minutos registrados do dia; o começo do dia ficou de fora.</p>}

      {pessoas.length > 0 && (
        <table className="tabela tabela-empilha">
          <thead>
            <tr>
              <th scope="col">Pessoa</th>
              <th scope="col">Período</th>
              <th scope="col">Atividade</th>
              <th scope="col">Consultas ao banco</th>
            </tr>
          </thead>
          <tbody>
            {pessoas.map(p => (
              <tr key={p.email} style={p.email === aberta ? { background: 'var(--superficie)' } : undefined}>
                <td>
                  <button type="button" className="text-left" onClick={() => setAberta(p.email === aberta ? null : p.email)} aria-expanded={p.email === aberta}>
                    <b>{nomeDe(p.email)}</b>
                    <span className="sub">{p.sessoes} {p.sessoes === 1 ? 'sessão' : 'sessões'} · {p.email === aberta ? 'fechar detalhes' : 'ver detalhes'}</span>
                  </button>
                </td>
                <td data-rotulo="Período">{hora(p.inicio)}–{hora(p.fim)}<span className="sub">{duracao(p.ativoMs)} com a tela à vista</span></td>
                <td data-rotulo="Atividade">
                  {milhar(p.cliques)} cliques
                  <span className="sub">
                    {p.erros ? <span style={{ color: 'var(--atraso)' }}>{p.erros} {p.erros === 1 ? 'erro' : 'erros'}</span> : 'sem erros'}
                    {p.alarmes > 0 && <> · <b style={{ color: 'var(--atraso)' }}>{p.alarmes} {p.alarmes === 1 ? 'alarme' : 'alarmes'} de loop</b></>}
                  </span>
                </td>
                <td data-rotulo="Consultas">{milhar(p.consultasAbertas)} {p.consultasAbertas === 1 ? 'consulta aberta' : 'consultas abertas'}
                  <span className="sub" title="Teto estimado. O banco cobra por varredura e reaproveita o que já está no navegador; o custo real está no painel do Firebase.">até {milhar(p.docsLidos)} documentos recebidos</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {pessoa && <DetalheDaPessoa p={pessoa} nome={nomeDe(pessoa.email)} />}
    </div>
  );
};

const DetalheDaPessoa: React.FC<{ p: UsoDaPessoa; nome: string }> = ({ p, nome }) => {
  const [todos, setTodos] = useState(false);
  const eventos = todos ? p.eventos : p.eventos.slice(-300);
  return (
    <section className="space-y-4" aria-label={`Detalhes do uso de ${nome}`}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="rotulo">Tempo por tela</h4>
          <ul className="text-[13px] space-y-1">
            {p.telas.map(t => <li key={t.r} className="flex justify-between gap-3"><span className="[overflow-wrap:anywhere]">{t.r}</span><b>{duracao(t.ms)}</b></li>)}
            {!p.telas.length && <li style={{ color: 'var(--tinta-3)' }}>—</li>}
          </ul>
        </div>
        <div>
          <h4 className="rotulo">Consultas que mais leram</h4>
          <ul className="text-[13px] space-y-1">
            {p.consultas.slice(0, 12).map(c => (
              <li key={c.q} className="flex justify-between gap-3">
                <span className="[overflow-wrap:anywhere]">{c.q}</span>
                <span className="whitespace-nowrap"><b>{milhar(c.d + c.gd)}</b> docs · {c.a} assin.{c.g ? ` · ${c.g} avulsas` : ''}</span>
              </li>
            ))}
            {!p.consultas.length && <li style={{ color: 'var(--tinta-3)' }}>—</li>}
          </ul>
        </div>
      </div>
      <div>
        <h4 className="rotulo">Linha do tempo ({milhar(p.eventos.length)} eventos)</h4>
        {!todos && p.eventos.length > 300 && (
          <button type="button" className="btn" onClick={() => setTodos(true)}>Mostrar os {milhar(p.eventos.length)} (mostrando os últimos 300)</button>
        )}
        <ol className="text-[13px] space-y-0.5 mt-2">
          {eventos.map((e, i) => (
            <li key={i} className="flex gap-3" style={e.k === 'erro' || e.k === 'alarme' ? { color: 'var(--atraso)' } : undefined}>
              <span className="tabular-nums whitespace-nowrap" style={{ color: 'var(--tinta-3)' }}>{hora(e.t)}</span>
              <span className="[overflow-wrap:anywhere]">
                <b>{NOME_DO_EVENTO[e.k] || e.k}</b>
                {'r' in e && e.r ? ` · ${e.r}` : ''}
                {'v' in e && e.v ? ` → ${e.v}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
};
