import PitikApp from "../../PitikApp";
import { redirect } from "next/navigation";
import { CAGNOTTE_ENABLED } from "../../../src/lib/feature-flags";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  if (!CAGNOTTE_ENABLED) redirect("/");
  const { id } = await params;
  return <PitikApp screen="projectDetail" id={id} />;
}
