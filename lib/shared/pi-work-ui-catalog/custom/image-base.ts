import { createContext, useContext } from "react";

const PiWorkUiImageBaseContext = createContext<string | null>(null);

export const PiWorkUiImageBaseProvider = PiWorkUiImageBaseContext.Provider;

export function usePiWorkUiImageBase(): string | null {
  return useContext(PiWorkUiImageBaseContext);
}
