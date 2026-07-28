import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";

import {
  getLocale,
  setLocale as persistLocale,
  translate as t,
} from "./localization";
import type { UiLocale } from "./localization";

interface LocaleContextValue {
  locale: UiLocale;
  toggleLocale: () => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export interface LocaleProviderProps {
  children: ReactNode;
}

export function LocaleProvider({ children }: LocaleProviderProps) {
  const [locale, setLocale] = useState<UiLocale>(() => getLocale());

  const toggleLocale = useCallback(() => {
    const nextLocale = getLocale() === "en" ? "zh-CN" : "en";
    persistLocale(nextLocale);
    setLocale(nextLocale);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale === "zh-CN" ? "zh-Hans" : "en";
    document.title = t("page.title");
    document
      .querySelector<HTMLMetaElement>('meta[name="description"]')
      ?.setAttribute("content", t("meta.description"));
  }, [locale]);

  const value = useMemo(
    () => ({ locale, toggleLocale }),
    [locale, toggleLocale],
  );

  return (
    <LocaleContext.Provider value={value}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (!value) {
    throw new Error("useLocale must be used inside LocaleProvider");
  }
  return value;
}
