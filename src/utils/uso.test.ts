import { describe, it, expect, beforeEach } from 'vitest';
import { rotaSemValores, semDadoPessoal, rotuloDoClique, rotuloDaEscolha, tituloDaJanela } from './usoLimpeza';
import { resumirUso, OCIOSO_MS, type LoteDeUso } from './usoResumo';
import { chaveDaConsulta, registrarAssinatura, registrarResposta, registrarLeituraAvulsa, esvaziarLeituras, ouvirAlarme, ASSINATURAS_DE_LOOP, marcarOrigem, MAX_LEITURAS } from '../lib/usoLeituras';

describe('limpeza do registro de uso (nada pessoal vai para o banco)', () => {
  it('rota perde os valores, fica com as chaves', () => {
    expect(rotaSemValores('#/experiencia?pessoa=Maria+da+Silva')).toBe('#/experiencia?pessoa=…');
    expect(rotaSemValores('#/integracao?situacao=x&admissao=2026-10')).toBe('#/integracao?situacao=…&admissao=…');
    expect(rotaSemValores('#/vagas')).toBe('#/vagas');
  });
  it('tira nome, e-mail e números; rótulo comum passa', () => {
    expect(semDadoPessoal('Nova seleção')).toBe('Nova seleção');
    expect(semDadoPessoal('Raimundo Irineu Pereira Mariano Auxiliar')).toBe('[nome]');
    expect(semDadoPessoal('Abrir ficha de Maria da Silva')).toBe('Abrir ficha de [nome]');
    expect(semDadoPessoal('Falhou para ana.souza@christus.com.br')).toBe('Falhou para [e-mail]');
    expect(semDadoPessoal('Ligar (85) 99999-1234')).toBe('Ligar [número]');
    expect(semDadoPessoal('Contratar MARIA DA SILVA')).toBe('Contratar [nome]');
    expect(semDadoPessoal('Seleção de ASG')).toBe('Seleção de ASG');
    expect(semDadoPessoal('Missing permissions: diario/ana@christus.com.br__2026-11-18')).toBe('Missing permissions: diario/[e-mail]');
    expect(semDadoPessoal('x'.repeat(60))).toHaveLength(40);
  });
});

describe('rótulos de clique, escolha e janela (revisão de segurança de 18/11/2026)', () => {
  it('na linha: só ação conhecida; primeiro nome sozinho NÃO passa', () => {
    expect(rotuloDoClique('Editar', true)).toBe('Editar');
    expect(rotuloDoClique(' Excluir ', true)).toBe('Excluir');
    for (const nome of ['Joana', 'joana', 'JOANA', 'Maria S.', 'maria da silva']) expect(rotuloDoClique(nome, true)).toBe('(item da lista)');
  });
  it('fora da linha: texto visível limpo', () => {
    expect(rotuloDoClique('Nova seleção', false)).toBe('Nova seleção');
    expect(rotuloDoClique('Ver vagas de Ana Lima', false)).toBe('Ver vagas de [nome]');
  });
  it('escolha dentro de linha (presença com o nome) não leva o rótulo', () => {
    expect(rotuloDaEscolha('joana', true)).toBe('(item da lista)');
    expect(rotuloDaEscolha('Status', false)).toBe('Status');
  });
  it('janela: só o rótulo declarado; sem ele, "janela" — nunca o título da tela', () => {
    expect(tituloDaJanela('Entrevista de desligamento')).toBe('Entrevista de desligamento');
    expect(tituloDaJanela(null)).toBe('janela');
    expect(tituloDaJanela(undefined)).toBe('janela');
  });
});

describe('leituras por consulta', () => {
  beforeEach(() => { esvaziarLeituras(); ouvirAlarme(null); });
  it('chave leva coleção, campos e só o valor do escopo', () => {
    const q = { type: 'query', _query: { path: { segments: ['candidatos'] }, filters: [
      { field: { segments: ['escopo'] }, op: '==', value: { stringValue: 'universidade' } },
      { filters: [{ field: { segments: ['nomeNorm'] }, op: 'in', value: { arrayValue: { values: [{ stringValue: 'maria' }] } } }] },
    ] } };
    expect(chaveDaConsulta(q)).toBe('candidatos?escopo==universidade&nomeNormin');
    expect(chaveDaConsulta({ type: 'document', path: 'usuarios/a@b.com' })).toBe('doc:usuarios');
    expect(chaveDaConsulta(null)).toBe('?');
  });
  it('soma assinaturas, respostas e leituras avulsas, e zera ao esvaziar', () => {
    marcarOrigem('tela #/vagas');
    registrarAssinatura('vagas'); registrarResposta('vagas', 261); registrarResposta('vagas', 0);
    registrarLeituraAvulsa('candidatos', 40);
    expect(esvaziarLeituras()).toEqual([{ q: 'vagas', o: 'tela #/vagas', a: 1, s: 1, d: 261, dm: 261, g: 0, gd: 0 }, { q: 'candidatos', o: 'tela #/vagas', a: 0, s: 0, d: 0, dm: 0, g: 1, gd: 40 }]);
    expect(esvaziarLeituras()).toEqual([]);
  });
  it('a mesma consulta aberta por ações diferentes fica em linhas separadas, cada uma com a sua', () => {
    marcarOrigem('tela #/selecoes');
    registrarAssinatura('candidatos'); registrarResposta('candidatos', 900);
    marcarOrigem('janela Ficha da pessoa');
    registrarAssinatura('candidatos'); registrarResposta('candidatos', 5);
    // A resposta que chega depois fica com a origem de quando a consulta ABRIU.
    registrarResposta('candidatos', 30, 'tela #/selecoes');
    expect(esvaziarLeituras()).toEqual([
      { q: 'candidatos', o: 'tela #/selecoes', a: 1, s: 2, d: 930, dm: 930, g: 0, gd: 0 },
      { q: 'candidatos', o: 'janela Ficha da pessoa', a: 1, s: 1, d: 5, dm: 5, g: 0, gd: 0 },
    ]);
  });
  it(`passou de ${MAX_LEITURAS} linhas: ficam as que mais leram e o resto vira "(outras)" — a regra recusaria o lote inteiro`, () => {
    for (let i = 0; i < 150; i++) { marcarOrigem(`clique b${i}`); registrarAssinatura('c'); registrarResposta('c', i + 1); }
    const saida = esvaziarLeituras();
    expect(saida).toHaveLength(MAX_LEITURAS);
    expect(saida[0]).toMatchObject({ o: 'clique b149', d: 150 });
    const outras = saida.at(-1)!;
    expect(outras).toMatchObject({ q: '(outras)', o: '(várias)', a: 150 - (MAX_LEITURAS - 1) });
    // Nada se perde na soma.
    expect(saida.reduce((t, c) => t + c.d, 0)).toBe((150 * 151) / 2);
  });
  it('origem longa é cortada', () => {
    marcarOrigem('tela ' + 'x'.repeat(200));
    registrarAssinatura('v');
    expect(esvaziarLeituras()[0].o).toHaveLength(80);
  });
  it(`${ASSINATURAS_DE_LOOP} assinaturas da mesma consulta em 1 min dão UM alarme por minuto`, () => {
    const alarmes: string[] = [];
    ouvirAlarme(q => alarmes.push(q));
    for (let i = 0; i < 25; i++) registrarAssinatura('candidatos', 1000 + i * 1000);
    expect(alarmes).toEqual(['candidatos']);
    // Seguiu em loop no minuto seguinte: alarma de novo.
    for (let i = 0; i < 25; i++) registrarAssinatura('candidatos', 70_000 + i * 1000);
    expect(alarmes).toHaveLength(2);
    // Uma assinatura solta, muito depois, não alarma.
    registrarAssinatura('candidatos', 500_000);
    expect(alarmes).toHaveLength(2);
  });
});

describe('resumo por pessoa', () => {
  const lote = (p: Partial<LoteDeUso>): LoteDeUso => ({ email: 'a@x', sessao: 's1', de: 0, ate: 0, eventos: [], leituras: [], ...p });
  it('tempo por tela só com a aba à vista e sem silêncio longo', () => {
    const [r] = resumirUso([lote({ de: 0, ate: 20 * 60_000, eventos: [
      { t: 0, k: 'tela', r: '#/vagas' },
      { t: 60_000, k: 'tela', r: '#/selecoes' },
      { t: 120_000, k: 'oculta' },
      { t: 600_000, k: 'visivel' },
      { t: 660_000, k: 'clique', r: 'Salvar' },
      { t: 660_000 + OCIOSO_MS * 2, k: 'tela', r: '#/vagas' },
    ] })]);
    // vagas 1 min; seleções 1 min antes de ocultar + 1 min depois + o silêncio de 10 min cortado em 5.
    // A volta a Vagas veio depois do fim do lote: não soma.
    expect(r.telas).toEqual([{ r: '#/selecoes', ms: 120_000 + OCIOSO_MS }, { r: '#/vagas', ms: 60_000 }]);
    expect(r.ativoMs).toBe(180_000 + OCIOSO_MS);
    expect(r.cliques).toBe(1);
  });
  it('sessão que atravessou a meia-noite: o lote de hoje traz a tela e conta o tempo', () => {
    // Só os lotes de HOJE (a tela lê um dia): cada lote abre com "onde estava".
    const lotes = Array.from({ length: 3 }, (_, i) => lote({ de: i * 60_000, ate: (i + 1) * 60_000, eventos: [
      { t: i * 60_000, k: 'tela', r: '#/selecoes' }, { t: i * 60_000 + 30_000, k: 'clique', r: 'Salvar' },
    ] }));
    const [r] = resumirUso(lotes);
    expect(r.ativoMs).toBe(180_000);
    expect(r.telas).toEqual([{ r: '#/selecoes', ms: 180_000 }]);
  });
  it('duas abas à vista ao mesmo tempo não contam o tempo em dobro', () => {
    const aba = (sessao: string) => lote({ sessao, de: 0, ate: 120_000, eventos: [{ t: 0, k: 'tela', r: '#/vagas' }, { t: 120_000, k: 'clique', r: 'x' }] });
    expect(resumirUso([aba('s1'), aba('s2')])[0].ativoMs).toBe(120_000);
  });
  it('sessão que começa com a aba escondida não conta', () => {
    const [r] = resumirUso([lote({ de: 0, ate: 120_000, eventos: [{ t: 0, k: 'tela', r: '#/vagas' }, { t: 0, k: 'oculta' }, { t: 60_000, k: 'clique', r: 'x' }] })]);
    expect(r.ativoMs).toBe(0);
  });
  it('junta as consultas dos lotes e ordena as pessoas pelo que leram', () => {
    const r = resumirUso([
      lote({ email: 'b@x', leituras: [{ q: 'vagas', a: 1, s: 1, d: 10, g: 0, gd: 0 }] }),
      lote({ leituras: [{ q: 'candidatos', a: 30, s: 30, d: 16_000, g: 0, gd: 0 }] }),
      lote({ sessao: 's2', leituras: [{ q: 'candidatos', a: 2, s: 2, d: 1000, g: 1, gd: 50 }] }),
    ]);
    expect(r.map(p => [p.email, p.docsLidos, p.sessoes, p.consultasAbertas])).toEqual([['a@x', 17_050, 2, 33], ['b@x', 10, 1, 1]]);
    expect(r[0].consultas[0]).toEqual({ q: 'candidatos', a: 32, s: 32, d: 17_000, g: 1, gd: 50 });
  });
  it('ordena por alarme e depois por consultas abertas — não pelo teto de documentos', () => {
    const r = resumirUso([
      lote({ email: 'muitos-docs@x', leituras: [{ q: 'vagas', a: 1, s: 1, d: 9_000, g: 0, gd: 0 }] }),
      lote({ email: 'loop@x', leituras: [{ q: 'candidatos', a: 12, s: 12, d: 50, g: 0, gd: 0 }],
        eventos: [{ t: 0, k: 'alarme', r: 'candidatos', v: '12 assinaturas em 1 min' }] }),
      lote({ email: 'mexe@x', leituras: [{ q: 'selecoes', a: 5, s: 5, d: 100, g: 2, gd: 4 }] }),
    ]);
    expect(r.map(p => p.email)).toEqual(['loop@x', 'mexe@x', 'muitos-docs@x']);
  });
});
