/** "Pão  Francês" e "pao frances" sao a mesma descricao na lista de sugestoes. */
export const descriptionKey = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
