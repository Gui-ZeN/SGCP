import { describe, it, expect } from 'vitest';
import { ehNatal, MENSAGEM_NATAL, ASSINATURA_NATAL } from './natal';

describe('ehNatal', () => {
  it('de 1º de dezembro a 6 de janeiro (Dia de Reis)', () => {
    expect(ehNatal(new Date(2026, 10, 30))).toBe(false); // 30/11
    expect(ehNatal(new Date(2026, 11, 1))).toBe(true);   // 01/12
    expect(ehNatal(new Date(2026, 11, 31))).toBe(true);  // 31/12
    expect(ehNatal(new Date(2027, 0, 6))).toBe(true);    // 06/01
    expect(ehNatal(new Date(2027, 0, 7))).toBe(false);   // 07/01
    expect(ehNatal(new Date(2027, 1, 6))).toBe(false);   // 06/02: dia ≤ 6, mês errado
  });
});

describe('mensagem de fim de ano', () => {
  it('não fala do ano corrente (vale também em janeiro) nem cita número', () => {
    expect(`${MENSAGEM_NATAL} ${ASSINATURA_NATAL}`).not.toMatch(/este ano|\d/i);
  });
});
