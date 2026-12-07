/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * O disparo das 18h só lê o log do ANO quando há alguém do Colégio no dia?
 *
 * Existe porque em 03/12/2026 a medição do banco (Firestore Enterprise) mostrou
 * ~8 mil unidades de leitura por dia vindas daqui — inclusive sábado e domingo,
 * quando ninguém registra nada: o handler lia o ano inteiro e só depois
 * descobria que não havia e-mail a mandar.
 *
 * O Firestore e o Gmail são simulados (fetch e nodemailer); o que se confere é
 * o EFEITO — quais consultas saíram, o que foi gravado em `ultimoDisparo` e
 * quantos e-mails foram enviados —, não só a resposta.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn(async () => ({})) }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail }) } }));

import handler from './selecoes-do-dia';

const COLEGIO = 'arlana@christus.com.br';
const UNIVERSIDADE = 'coord.uni@christus.com.br';
// 18h de Fortaleza de 03/12/2026 = 21h UTC.
const AGORA = '2026-12-03T21:00:00.000Z';
const INICIO_DO_ANO = '2026-01-01T03:00:00.000Z';

const texto = (v: string) => ({ stringValue: v });
const doc = (colecao: string, id: string, fields: Record<string, any>) => ({
  name: `projects/p/databases/b/documents/${colecao}/${id}`, fields,
});
const linhaDeLog = (usuario: string, timestamp: string) => doc('logs', `${usuario}-${timestamp}`, {
  usuario: texto(usuario), timestamp: texto(timestamp), acao: texto('CRIOU'),
  modulo: texto('Vagas'), detalhes: texto('Abriu vaga'),
});

interface Cenario { logs?: any[]; diarios?: any[] }

/** Firestore REST simulado. Guarda cada consulta ao log e cada gravação. */
function simular({ logs = [], diarios = [] }: Cenario) {
  const consultasAoLog: { inicio: string; fim: string }[] = [];
  const gravacoes: any[] = [];
  const colecoes: Record<string, any[]> = {
    config: [doc('config', 'notificacoes', {
      destinatariosSelecoes: { arrayValue: { values: [texto('diretor@christus.com.br')] } },
      selecoesAtivo: { booleanValue: true },
    })],
    usuarios: [
      doc('usuarios', 'a', { email: texto(COLEGIO), nome: texto('Arlana Gomes'), unidade: texto('colegio') }),
      doc('usuarios', 'u', { email: texto(UNIVERSIDADE), nome: texto('Coord Uni'), unidade: texto('universidade') }),
    ],
    sedes: [],
    diario: diarios,
    tarefasDiario: [],
  };

  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const responde = (corpo: any, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => corpo });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return responde({ access_token: 'tk' });
    if (url.endsWith(':runQuery')) {
      const filtros = JSON.parse(init.body).structuredQuery.where.compositeFilter.filters;
      const valor = (op: string) => filtros.find((f: any) => f.fieldFilter.op === op)?.fieldFilter.value.stringValue;
      const faixa = { inicio: valor('GREATER_THAN_OR_EQUAL'), fim: valor('LESS_THAN') };
      consultasAoLog.push(faixa);
      const dentro = logs.filter(l => {
        const t = l.fields.timestamp.stringValue;
        return t >= faixa.inicio && t < faixa.fim;
      });
      // runQuery sem resultado devolve um item só com readTime.
      return responde(dentro.length ? dentro.map(d => ({ document: d })) : [{ readTime: AGORA }]);
    }
    // O acumulado selado (relatoAcumulado): nenhum resumo existe; o commit é aceito.
    if (url.endsWith(':batchGet')) return responde(JSON.parse(init.body).documents.map((n: string) => ({ missing: n })));
    if (url.endsWith(':commit')) return responde({});
    if (init.method === 'PATCH') {
      gravacoes.push(JSON.parse(init.body).fields.ultimoDisparo.mapValue.fields);
      return responde({});
    }
    const colecao = Object.keys(colecoes).find(c => url.includes(`/documents/${c}?`));
    if (colecao) return responde({ documents: colecoes[colecao] });
    throw new Error(`fetch inesperado: ${url}`);
  }));

  return { consultasAoLog, gravacoes };
}

const resposta = () => {
  const r: any = { codigo: 0, corpo: null };
  r.status = (c: number) => { r.codigo = c; return r; };
  r.json = (b: any) => { r.corpo = b; return r; };
  return r;
};
const disparar = async () => {
  const res = resposta();
  await handler({ headers: { authorization: 'Bearer segredo-de-teste' } }, res);
  return res;
};

describe('selecoes-do-dia: só lê o log do ano quando há e-mail a mandar', () => {
  const antes = { ...process.env };
  beforeEach(() => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.CRON_SECRET = 'segredo-de-teste';
    process.env.SMTP_USER = 'remetente@christus.com.br';
    process.env.SMTP_APP_PASSWORD = 'senha';
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'conta@p.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(AGORA));
    sendMail.mockClear();
  });
  afterEach(() => {
    process.env = { ...antes };
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('dia sem nada: não consulta o ano e registra o mesmo motivo de antes', async () => {
    // Log de ontem e de outubro existem — só não são de hoje.
    const sim = simular({ logs: [
      linhaDeLog(COLEGIO, '2026-12-02T14:00:00.000Z'),
      linhaDeLog(COLEGIO, '2026-10-10T14:00:00.000Z'),
    ] });
    const res = await disparar();

    expect(res.codigo).toBe(200);
    expect(res.corpo).toEqual({ enviado: false, motivo: 'nada registrado em 03/12/2026' });
    expect(sim.consultasAoLog.some(c => c.inicio === INICIO_DO_ANO)).toBe(false);
    // A única consulta ao log é a do dia de Fortaleza: 03:00 UTC a 03:00 UTC.
    expect(sim.consultasAoLog).toEqual([
      { inicio: '2026-12-03T03:00:00.000Z', fim: '2026-12-04T03:00:00.000Z' },
    ]);
    expect(sendMail).not.toHaveBeenCalled();
    expect(sim.gravacoes).toHaveLength(1);
    expect(sim.gravacoes[0].motivo).toEqual({ stringValue: 'nada registrado por ninguém neste dia' });
    expect(sim.gravacoes[0].enviado).toEqual({ booleanValue: false });
    // config (1) + usuarios (2) + sedes (0) + diario (0) + tarefas (0) + log de hoje (0)
    expect(sim.gravacoes[0].docsLidos).toEqual({ integerValue: '3' });
  });

  it('dia só com "Meu dia" de alguém do Colégio: o e-mail sai, com o acumulado do ano', async () => {
    const sim = simular({
      logs: [linhaDeLog(COLEGIO, '2026-10-10T14:00:00.000Z')],
      diarios: [doc('diario', 'd1', {
        email: texto(COLEGIO), data: texto('03/12/2026'),
        contagens: { mapValue: { fields: { atendimentos: { integerValue: '4' } } } },
      })],
    });
    const res = await disparar();

    expect(res.corpo.enviado).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const enviado = (sendMail.mock.calls[0] as any[])[0];
    expect(enviado.to).toEqual(['diretor@christus.com.br']);
    expect(enviado.subject).toBe('Resumo do dia - 03/12/2026 - Arlana Gomes');
    expect(enviado.text).toContain('Atendimentos a colaboradores: 4.');
    // O ano foi lido (o acumulado precisa dele) e chegou ao e-mail.
    expect(sim.consultasAoLog.some(c => c.inicio === INICIO_DO_ANO)).toBe(true);
    expect(enviado.text).toContain('No ano: 1 vaga aberta');
    // config (1) + usuarios (2) + diario (1) + log de hoje (0) + log do ano (1)
    expect(sim.gravacoes.at(-1).docsLidos).toEqual({ integerValue: '5' });
  });

  it('dia com log só da Universidade: nada sai e o ano não é lido', async () => {
    const sim = simular({ logs: [linhaDeLog(UNIVERSIDADE, '2026-12-03T13:00:00.000Z')] });
    const res = await disparar();

    expect(res.corpo.enviado).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
    expect(sim.consultasAoLog.some(c => c.inicio === INICIO_DO_ANO)).toBe(false);
    expect(sim.gravacoes.at(-1).motivo).toEqual({ stringValue: 'nada registrado por ninguém neste dia' });
  });
});
