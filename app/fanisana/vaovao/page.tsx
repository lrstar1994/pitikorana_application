import PitikApp from "../../PitikApp";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  return <PitikApp screen="new" id={id} />;
}
