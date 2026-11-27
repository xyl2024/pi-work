import { I18nProvider } from "@/hooks/useI18n";
import { H5Unavailable } from "@/components/h5/H5Unavailable";

export default function H5UnavailablePage() {
  return (
    <I18nProvider>
      <H5Unavailable />
    </I18nProvider>
  );
}
