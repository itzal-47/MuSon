import { describe, expect, it } from 'vitest';
import { mapDatabaseWriteError } from './databaseErrors';

describe('mapDatabaseWriteError', () => {
  it('explica a recusa de publicação por perfil inelegível', () => {
    expect(mapDatabaseWriteError({ code: '42501' }, 'track')).toContain('artista ou produtor');
  });

  it('explica a unicidade de pedido pendente', () => {
    expect(mapDatabaseWriteError({ code: '23505' }, 'payment')).toContain('pedido pendente');
  });

  it('não expõe mensagens SQL arbitrárias', () => {
    expect(mapDatabaseWriteError({ message: 'private SQL detail' }, 'track')).toBe('Não foi possível publicar a faixa. Tenta novamente.');
  });
});
