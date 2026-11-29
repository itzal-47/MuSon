export interface DatabaseErrorLike {
  code?: string;
  message?: string;
}

export function mapDatabaseWriteError(error: DatabaseErrorLike, action: 'track' | 'payment'): string {
  const message = (error.message || '').toLowerCase();
  if (error.code === '42501' || message.includes('row-level security') || message.includes('permission denied')) {
    return action === 'track'
      ? 'Não tens permissão para publicar esta faixa. Confirma que o teu perfil é de artista ou produtor.'
      : 'Inicia sessão para criar um pedido de pagamento.';
  }
  if (error.code === '23505') return 'Já existe um pedido pendente para este plano.';
  if (error.code === '23503' || message.includes('plano não está disponível')) {
    return 'Este plano já não está disponível. Atualiza a página e escolhe outro.';
  }
  return action === 'track' ? 'Não foi possível publicar a faixa. Tenta novamente.' : 'Não foi possível criar o pedido. Tenta novamente.';
}
