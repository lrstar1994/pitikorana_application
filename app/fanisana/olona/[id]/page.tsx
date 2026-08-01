import PitikApp from "../../../PitikApp";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PitikApp screen="person" id={id} />;
}
