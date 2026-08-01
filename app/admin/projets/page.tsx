import PitikApp from "../../PitikApp";
import { redirect } from "next/navigation";
import { CAGNOTTE_ENABLED } from "../../../src/lib/feature-flags";

export default function Page() {
  if (!CAGNOTTE_ENABLED) redirect("/");
  return <PitikApp screen="projectAdmin" />;
}
