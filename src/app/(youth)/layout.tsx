import { YouthApp } from "@/components/screens/YouthApp";
import { getViewer } from "@/server/auth/viewer";
import { getYouthData } from "@/server/youth/data";

/*
 * Youth app. The data for every tab is loaded once here, so switching tabs is instant.
 * The pages below only mark which route was opened.
 */
export default async function YouthLayout({ children }: LayoutProps<"/">) {
  const [data, viewer] = await Promise.all([getYouthData(), getViewer()]);
  return (
    <YouthApp data={data} viewer={viewer}>
      {children}
    </YouthApp>
  );
}
