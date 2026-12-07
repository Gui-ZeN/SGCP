/**
 * O disparo das 18h sela o acumulado do relato (`relatoAcumulado`).
 *
 * Firestore e Gmail simulados; o que se confere é o EFEITO — o documento que
 * vai no commit (selo, janela, dias mantidos e recontados) —, não a resposta.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'node:crypto';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn(async () => ({})) }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail }) } }));

import handler, { VERSAO_REGRA, deValor, paraValor, type ResumoAcumulado } from './selecoes-do-dia';

const A = 'arlana@christus.com.br';
const texto = (v: string) => ({ stringValue: v });
const doc = (colecao: string, id: string, fields: Record<string, any>) => ({
  name: `projects/p/databases/b/documents/${colecao}/${id}`, fields,
});
let n = 0;
/** Uma integração registrada (marco da posição 3) no instante dado. */
const integracao = (usuario: string, timestamp: string, escopo?: string) => doc('logs', `l${n++}`, {
  usuario: texto(usuario), timestamp: texto(timestamp), acao: texto('CRIOU'),
  modulo: texto('Integrações'), detalhes: texto(''), ...(escopo ? { escopo: texto(escopo) } : {}),
});
const resumo = (r: ResumoAcumulado) => ({ name: `projects/p/databases/b/documents/relatoAcumulado/${r.escopo}_${r.mes}`, fields: paraValor(r).mapValue.fields });

interface Cenario { agora: string; logs: any[]; resumos?: ResumoAcumulado[]; commitFalha?: boolean }

function simular({ agora, logs, resumos = [], commitFalha = false }: Cenario) {
  const commits: ResumoAcumulado[][] = [];
  const pedidos: string[][] = [];
  const disparos: any[] = [];
  const colecoes: Record<string, any[]> = {
    config: [doc('config', 'notificacoes', {
      destinatariosSelecoes: { arrayValue: { values: [texto('diretor@christus.com.br')] } },
    })],
    usuarios: [doc('usuarios', 'a', { email: texto(A), nome: texto('Arlana'), unidade: texto('colegio') })],
    sedes: [], diario: [], tarefasDiario: [],
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const responde = (corpo: any, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => corpo });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return responde({ access_token: 'tk' });
    if (url.endsWith(':runQuery')) {
      const f = JSON.parse(init.body).structuredQuery.where.compositeFilter.filters;
      const v = (op: string) => f.find((x: any) => x.fieldFilter.op === op).fieldFilter.value.stringValue;
      const dentro = logs.filter(l => l.fields.timestamp.stringValue >= v('GREATER_THAN_OR_EQUAL') && l.fields.timestamp.stringValue < v('LESS_THAN'));
      return responde(dentro.length ? dentro.map(d => ({ document: d })) : [{ readTime: agora }]);
    }
    if (url.endsWith(':batchGet')) {
      const nomes: string[] = JSON.parse(init.body).documents;
      pedidos.push(nomes.map(x => x.split('/').pop()!));
      return responde(nomes.map(nome => {
        const r = resumos.find(x => nome.endsWith(`/relatoAcumulado/${x.escopo}_${x.mes}`));
        return r ? { found: resumo(r) } : { missing: nome };
      }));
    }
    if (url.endsWith(':commit')) {
      if (commitFalha) return responde({ error: { message: 'PERMISSION_DENIED' } }, false);
      const writes = JSON.parse(init.body).writes;
      // O nome do documento casa com o conteúdo.
      for (const w of writes) {
        const r = deValor({ mapValue: { fields: w.update.fields } });
        expect(w.update.name.endsWith(`/relatoAcumulado/${r.escopo}_${r.mes}`)).toBe(true);
        expect(w.updateMask).toBeUndefined();
      }
      commits.push(writes.map((w: any) => deValor({ mapValue: { fields: w.update.fields } })));
      return responde({});
    }
    if (init.method === 'PATCH') { disparos.push(deValor(JSON.parse(init.body).fields.ultimoDisparo)); return responde({}); }
    const c = Object.keys(colecoes).find(k => url.includes(`/documents/${k}?`));
    if (c) return responde({ documents: colecoes[c] });
    throw new Error(`fetch inesperado: ${url}`);
  }));
  return { commits, pedidos, disparos };
}

const disparar = async () => {
  const res: any = { codigo: 0, corpo: null };
  res.status = (c: number) => { res.codigo = c; return res; };
  res.json = (b: any) => { res.corpo = b; return res; };
  await handler({ headers: { authorization: 'Bearer s' } }, res);
  return res;
};

describe('selecoes-do-dia: sela o acumulado do relato', () => {
  const antes = { ...process.env };
  beforeEach(() => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    process.env.CRON_SECRET = 's';
    process.env.SMTP_USER = 'remetente@christus.com.br';
    process.env.SMTP_APP_PASSWORD = 'x';
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: 'c@p.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    sendMail.mockClear();
  });
  afterEach(() => { process.env = { ...antes }; vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('reconta de seladoAte − 7 até ontem, mantém o resto e sela em ontem', async () => {
    vi.setSystemTime(new Date('2026-12-20T21:00:00.000Z')); // 18h de 20/12
    const sim = simular({
      agora: '2026-12-20T21:00:00.000Z',
      logs: [
        integracao(A, '2026-12-03T13:00:00.000Z', 'colegio'),  // fora da janela: vale o resumo (7), não o log
        integracao(A, '2026-12-10T13:00:00.000Z', 'colegio'),  // na janela: recontado
        integracao(A, '2026-12-20T02:30:00.000Z', 'colegio'),  // 23:30 de 19/12 em Fortaleza
        integracao(A, '2026-12-12T13:00:00.000Z', 'universidade'), // só no documento da Universidade
        integracao(A, '2026-12-12T14:00:00.000Z'),             // legado sem escopo: ignorado
        integracao('sistema', '2026-12-11T13:00:00.000Z', 'colegio'),
        integracao(A, '2026-12-20T13:00:00.000Z', 'colegio'),  // hoje: não é selado
      ],
      resumos: [{
        escopo: 'colegio', mes: '2026-12', versaoRegra: VERSAO_REGRA, seladoAte: '2026-12-15', geradoEm: 'x',
        dias: { '03': { [A]: [0, 0, 0, 7, 0, 0] }, '10': { [A]: [0, 0, 0, 5, 0, 0] }, '14': { 'outra@x.com': [1, 0, 0, 0, 0, 0] } },
      }, { escopo: 'colegio', mes: '2026-11', versaoRegra: VERSAO_REGRA, seladoAte: '2026-12-07', dias: {} }],
    });
    const res = await disparar();

    expect(res.corpo.enviado).toBe(true);
    expect(sim.pedidos).toEqual([['colegio_2026-11', 'colegio_2026-12', 'universidade_2026-11', 'universidade_2026-12']]);
    expect(sim.commits).toHaveLength(1);
    // Colégio: novembro está em dia e fora da janela (08/12 a 19/12) e não é
    // regravado. Universidade: sem resumo nenhum, os dois meses são criados.
    expect(sim.commits[0].map(d => `${d.escopo}_${d.mes}`)).toEqual(['colegio_2026-12', 'universidade_2026-11', 'universidade_2026-12']);
    const [dez, uniNov, uniDez] = sim.commits[0];
    // Cada unidade só com o próprio log: a linha da Universidade não vaza para o Colégio, nem o contrário.
    expect(uniDez.dias).toEqual({ '12': { [A]: [0, 0, 0, 1, 0, 0] } });
    expect(uniNov.dias).toEqual({});
    expect(uniDez.seladoAte).toBe('2026-12-19');
    expect(dez).toMatchObject({ escopo: 'colegio', mes: '2026-12', versaoRegra: VERSAO_REGRA, seladoAte: '2026-12-19' });
    expect(dez.dias).toEqual({
      '03': { [A]: [0, 0, 0, 7, 0, 0] }, // fora da janela: mantido como estava
      '10': { [A]: [0, 0, 0, 1, 0, 0] }, // recontado pelo log
      '19': { [A]: [0, 0, 0, 1, 0, 0] }, // a borda da meia-noite de Fortaleza
      // '14' sumiu: na janela e sem log; '20' (hoje) não entra.
    });
    expect(sim.disparos.at(-1).acumulado).toBe('selado até 2026-12-19 (3 documento(s))');
  });

  it('janela que cruza o mês: regrava o anterior (mantendo o começo dele) e cria o atual', async () => {
    vi.setSystemTime(new Date('2026-12-03T21:00:00.000Z'));
    const sim = simular({
      agora: '2026-12-03T21:00:00.000Z',
      logs: [
        integracao(A, '2026-11-26T13:00:00.000Z', 'colegio'),
        integracao(A, '2026-12-02T13:00:00.000Z', 'colegio'),
        integracao(A, '2026-12-03T13:00:00.000Z', 'colegio'),
      ],
      resumos: [{
        escopo: 'colegio', mes: '2026-11', versaoRegra: VERSAO_REGRA, seladoAte: '2026-11-30',
        dias: { '05': { [A]: [2, 0, 0, 0, 0, 0] }, '26': { [A]: [9, 0, 0, 0, 0, 0] } },
      }],
    });
    await disparar();
    const porMes = Object.fromEntries(sim.commits[0].filter(d => d.escopo === 'colegio').map(d => [d.mes, d]));
    expect(Object.keys(porMes).sort()).toEqual(['2026-11', '2026-12']);
    expect(porMes['2026-11'].seladoAte).toBe('2026-12-02');
    expect(porMes['2026-11'].dias).toEqual({ '05': { [A]: [2, 0, 0, 0, 0, 0] }, '26': { [A]: [0, 0, 0, 1, 0, 0] } });
    expect(porMes['2026-12'].dias).toEqual({ '02': { [A]: [0, 0, 0, 1, 0, 0] } });
  });

  it('resumo de outra versão da regra: refaz o mês inteiro', async () => {
    vi.setSystemTime(new Date('2026-12-20T21:00:00.000Z'));
    const sim = simular({
      agora: '2026-12-20T21:00:00.000Z',
      logs: [integracao(A, '2026-12-01T13:00:00.000Z', 'colegio'), integracao(A, '2026-12-20T13:00:00.000Z', 'colegio')],
      resumos: [
        { escopo: 'colegio', mes: '2026-12', versaoRegra: VERSAO_REGRA + 99, seladoAte: '2026-12-19', dias: { '03': { [A]: [7, 0, 0, 0, 0, 0] } } },
        { escopo: 'colegio', mes: '2026-11', versaoRegra: VERSAO_REGRA, seladoAte: '2026-12-01', dias: {} },
      ],
    });
    await disparar();
    const [dez] = sim.commits[0].filter(d => d.escopo === 'colegio' && d.mes === '2026-12');
    expect(dez.versaoRegra).toBe(VERSAO_REGRA);
    expect(dez.dias).toEqual({ '01': { [A]: [0, 0, 0, 1, 0, 0] } });
  });

  it('sem resumo nenhum (mês anterior ausente): cria os dois meses inteiros a partir do log do ano', async () => {
    vi.setSystemTime(new Date('2026-12-20T21:00:00.000Z'));
    const sim = simular({
      agora: '2026-12-20T21:00:00.000Z',
      logs: [integracao(A, '2026-11-02T13:00:00.000Z', 'colegio'), integracao(A, '2026-12-20T13:00:00.000Z', 'colegio')],
    });
    await disparar();
    expect(sim.commits[0].map(d => [d.escopo, d.mes, d.seladoAte, d.dias])).toEqual([
      ['colegio', '2026-11', '2026-12-19', { '02': { [A]: [0, 0, 0, 1, 0, 0] } }],
      ['colegio', '2026-12', '2026-12-19', {}],
      ['universidade', '2026-11', '2026-12-19', {}],
      ['universidade', '2026-12', '2026-12-19', {}],
    ]);
  });

  it('dia vazio: nada é lido nem gravado no acumulado', async () => {
    vi.setSystemTime(new Date('2026-12-20T21:00:00.000Z'));
    const sim = simular({ agora: '2026-12-20T21:00:00.000Z', logs: [integracao(A, '2026-12-10T13:00:00.000Z', 'colegio')] });
    const res = await disparar();
    expect(res.corpo.enviado).toBe(false);
    expect(sim.pedidos).toEqual([]);
    expect(sim.commits).toEqual([]);
  });

  it('falha ao gravar o acumulado não impede o e-mail, e fica registrada', async () => {
    vi.setSystemTime(new Date('2026-12-20T21:00:00.000Z'));
    const sim = simular({ agora: '2026-12-20T21:00:00.000Z', logs: [integracao(A, '2026-12-20T13:00:00.000Z', 'colegio')], commitFalha: true });
    const res = await disparar();
    expect(res.corpo.enviado).toBe(true);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sim.disparos.at(-1).acumulado).toMatch(/^falhou: relatoAcumulado: gravação 500/);
  });

  it('2 de janeiro: não toca dezembro (o log lido é só do ano novo)', async () => {
    vi.setSystemTime(new Date('2027-01-02T21:00:00.000Z'));
    const sim = simular({ agora: '2027-01-02T21:00:00.000Z', logs: [integracao(A, '2027-01-02T13:00:00.000Z', 'colegio')] });
    await disparar();
    expect(sim.pedidos).toEqual([['colegio_2027-01', 'universidade_2027-01']]);
    expect(sim.commits[0].map(d => `${d.escopo}_${d.mes}`)).toEqual(['colegio_2027-01', 'universidade_2027-01']);
    expect(sim.commits[0][0].seladoAte).toBe('2027-01-01');
  });
});
