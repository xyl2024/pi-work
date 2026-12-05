"use strict";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ts = require("typescript");

module.exports = function transpileTypeScript(source) {
  const result = ts.transpileModule(source, {
    fileName: this.resourcePath,
    reportDiagnostics: false,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      isolatedModules: true,
      sourceMap: false,
      inlineSourceMap: false,
      removeComments: false,
    },
  });
  return result.outputText;
};
