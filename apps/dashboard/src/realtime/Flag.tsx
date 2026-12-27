const urls = import.meta.glob("../../node_modules/flag-icons/flags/4x3/??.svg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (cc: string) => names.of(cc) ?? cc;
export function Flag({ cc }: { cc: string }) {
  const src = urls[`../../node_modules/flag-icons/flags/4x3/${cc.toLowerCase()}.svg`];
  return src ? <img className="flag" src={src} alt="" width="16" height="12" /> : null;
}
