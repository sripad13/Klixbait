import { createContext, useContext } from "react";
import { pageLabel } from "./pages";
/** Titles seen in the current report, by page. */
export const Titles = createContext<Map<string, string | null | undefined>>(new Map());
export const useLabel = () => { const titles = useContext(Titles); return (name: string) => pageLabel(name, titles.get(name)); };
/** The title people know, with the address under it so no two pages can be mixed up. */
export function PageName({ name, short }: { name: string; short?: boolean }) {
  const label = useLabel()(name);
  return <span className="page-label"><span>{label}</span>{!short && <small>{name}</small>}</span>;
}
