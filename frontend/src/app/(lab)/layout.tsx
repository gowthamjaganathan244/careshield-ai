import { AppShell } from "@/components/shell/AppShell";
import { Providers } from "@/components/providers";

export default function LabLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <AppShell>{children}</AppShell>
    </Providers>
  );
}
