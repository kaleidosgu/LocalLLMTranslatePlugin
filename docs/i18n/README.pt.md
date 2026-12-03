# Local LLM Translate Plugin

[Voltar à página inicial e à lista de idiomas](../../README.md)

Extensão do Chrome que traduz texto selecionado ou páginas inteiras com um modelo local por meio de uma API compatível com OpenAI. O idioma de destino padrão é o chinês.

## Funcionalidades

- Selecione um texto e clique no ícone flutuante ou pressione `Ctrl + Shift + E` no Chrome para Windows para ver o original e a tradução.
- Na janela flutuante, é possível mudar o idioma de destino, copiar a tradução e substituir o trecho selecionado em campos de entrada ou áreas editáveis.
- O menu de contexto permite traduzir a página inteira, restaurar o original ou mostrar um trecho junto de sua tradução para chinês.
- A tradução da página oferece modo bilíngue e controles para pausar, continuar e parar.
- Idiomas de destino: chinês, japonês, inglês, coreano, russo, espanhol, português e italiano.

## Instalação

Requer Chrome 102 ou posterior. A extensão usa Manifest V3 e foi escrita em JavaScript, HTML e CSS. Não há etapa de compilação nem dependências npm.

1. Inicie um servidor local de modelo com API compatível com OpenAI, como o Ollama.
2. Abra `chrome://extensions/`, ative o modo de desenvolvedor e clique em **Carregar sem compactação**. Selecione a raiz do repositório, onde está o `manifest.json`.
3. Nas configurações da extensão, informe a URL base da API e o nome de um modelo instalado. Salve e teste a conexão. Para o Ollama, use `http://127.0.0.1:11434/v1`; a chave de API pode ficar vazia.
4. Selecione texto na página para traduzi-lo. O atalho pode ser alterado em `chrome://extensions/shortcuts`.

Somente endereços HTTP(S) locais são aceitos: `localhost`, `127.0.0.1` e `[::1]`. Se o Ollama responder com HTTP 403, defina `OLLAMA_ORIGINS` como `chrome-extension://ID_da_extensão` e reinicie o Ollama completamente.

## Desenvolvimento e testes

Para os testes, use Node.js 18 ou posterior. O código não precisa ser compilado.

```sh
npm run check
npm test
```

Páginas internas do Chrome e texto dentro de imagens não são traduzidos. Se o modelo continuar retornando o idioma errado, o trecho da página permanece no original. Consulte a [arquitetura](../architecture.md), o [guia de contribuição](../../CONTRIBUTING.md) e a [licença Apache 2.0](../../LICENSE).
