import { describe, it, expect } from 'vitest';
import { integracaoDaVaga, integracaoAoEditar, jaNaIntegracao, remarcacao, quandoTexto, experienciaDaVaga, experienciaAoEditar } from './integracao';

describe('integracaoDaVaga', () => {
  it('nome, cargo, setor, sede, admissão e o gestor como supervisor; entra como Não realizado', () => {
    const v = { vaga: 'ASG', setor: 'Infraestrutura', sede: 'DIONISIO TORRES', solicitante: 'Coord. Infra', codigo: 2147181020 };
    expect(integracaoDaVaga(v, ' Ana Lima ', '03/11/2026')).toEqual({
      nome: 'Ana Lima', funcao: 'ASG', setor: 'Infraestrutura', sede: 'DIONISIO TORRES', admissao: '03/11/2026',
      supervisor: 'Coord. Infra', status: 'Não realizado', observacao: 'Veio da vaga nº 2147181020.',
    });
  });
});

describe('jaNaIntegracao', () => {
  it('casa pelo nome sem acento, caixa ou espaço a mais; nome vazio nunca casa', () => {
    const lista = [{ nome: 'José  Lima' }];
    expect(jaNaIntegracao('jose lima', lista)).toBe(true);
    expect(jaNaIntegracao('José Lima Filho', lista)).toBe(false);
    expect(jaNaIntegracao('  ', [{ nome: '' }])).toBe(false);
  });
});

describe('integracaoAoEditar', () => {
  const vaga = { vaga: 'ASG', setor: 'Infra', sede: 'SUL', solicitante: 'Sup', codigo: 7, status: 'FECHADA', aprovado: '' } as any;
  it('aprovado preenchido depois em vaga já concluída: cria, sem data de admissão', () => {
    expect(integracaoAoEditar(vaga, { aprovado: ' Ana Lima ' }, [])).toMatchObject({ nome: 'Ana Lima', sede: 'SUL', admissao: '', status: 'Não realizado', observacao: 'Veio da vaga nº 7.' });
  });
  it('concluída pelo Status, com o aprovado que já estava na vaga: cria', () => {
    expect(integracaoAoEditar({ ...vaga, status: 'DOCUMENTAÇÃO', aprovado: 'Ana Lima' }, { status: 'FECHADA' }, [])?.nome).toBe('Ana Lima');
  });
  it('já na Integração (sem acento nem caixa), sem aprovado, ou vaga não concluída: não cria', () => {
    expect(integracaoAoEditar(vaga, { aprovado: 'ANA LIMÁ' }, [{ nome: 'Ana Lima' }])).toBeNull();
    expect(integracaoAoEditar(vaga, { aprovado: '  ' }, [])).toBeNull();
    expect(integracaoAoEditar({ ...vaga, status: 'ABERTA' }, { aprovado: 'Ana Lima' }, [])).toBeNull();
    expect(integracaoAoEditar(vaga, { status: 'REABERTA', aprovado: 'Ana Lima' }, [])).toBeNull();
  });
});

describe('remarcacao (faltou à integração)', () => {
  it('volta a "Não realizado" com a nova data e guarda a falta na observação', () => {
    expect(remarcacao({ dataIntegracao: '19/11 às 14h', observacao: 'Veio da vaga nº 7.' }, ' 26/11 às 14h ', '16/11/2026')).toEqual({
      status: 'Não realizado', dataIntegracao: '26/11 às 14h', observacao: 'Veio da vaga nº 7. Faltou em 19/11 às 14h; remarcada para 26/11 às 14h.',
    });
  });
  it('sem data marcada antes, a falta fica com o dia de hoje', () => {
    expect(remarcacao({}, '26/11', '16/11/2026').observacao).toBe('Faltou em 16/11/2026; remarcada para 26/11.');
  });
});

describe('quandoTexto (data do seletor)', () => {
  it('data com horário cheio, com minutos e sem horário', () => {
    expect(quandoTexto('2026-11-26', '14:00')).toBe('26/11/2026 às 14h');
    expect(quandoTexto('2026-11-26', '08:30')).toBe('26/11/2026 às 8h30');
    expect(quandoTexto('2026-11-26', '')).toBe('26/11/2026');
  });
});

describe('Experiência automática (18/11/2026)', () => {
  const vaga = { id: 'v1', vaga: 'Auxiliar', setor: 'ASG', sede: 'EUSEBIO', solicitante: 'Sup', codigo: 7, status: 'ABERTA' as const, aprovado: '' };
  it('concluída pelo Concluir: leva admissão, observação e a vaga de origem', () => {
    expect(experienciaDaVaga(vaga, ' Ana Souza ', '10/11/2026', ' ok ')).toEqual({
      colaborador: 'Ana Souza', funcao: 'Auxiliar', setor: 'ASG', sede: 'EUSEBIO', dataAdmissao: '10/11/2026',
      supervisor: 'Sup', status: 'EM_ANALISE', observacoes: 'ok', vagaId: 'v1', vagaCodigo: 7,
    });
  });
  it('concluída pelo Editar entra, sem admissão', () => {
    expect(experienciaAoEditar(vaga, { status: 'FECHADA', aprovado: 'Ana Souza' }, [])?.dataAdmissao).toBe('');
  });
  it('não duplica quem já está (sem acento nem caixa), nem cria sem aprovado ou sem concluir', () => {
    expect(experienciaAoEditar(vaga, { status: 'FECHADA', aprovado: 'ANA SOUZA' }, [{ colaborador: 'Ána Souza' }])).toBeNull();
    expect(experienciaAoEditar(vaga, { status: 'FECHADA' }, [])).toBeNull();
    expect(experienciaAoEditar(vaga, { aprovado: 'Ana Souza' }, [])).toBeNull();
  });
});
