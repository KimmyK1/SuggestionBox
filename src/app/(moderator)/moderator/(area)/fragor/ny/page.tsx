import { sources } from "@/config/app";
import { ModeratorPostFormScreen } from "@/components/screens/ModeratorPostFormScreen";
import { defaultDeadline, postKinds, type EditablePost } from "@/lib/posts";
import { requireStaffPage } from "@/server/moderator/guard";

/* New question, poll or info post. ?typ=info (or poll, council_question) picks the kind. */
export default async function NewPostPage({ searchParams }: PageProps<"/moderator/fragor/ny">) {
  await requireStaffPage();
  const { typ } = await searchParams;
  const kind = postKinds.find((k) => k === typ) ?? "poll";
  const deadline = defaultDeadline(new Date());
  const post: EditablePost = {
    id: null,
    phase: "draft",
    answers: 0,
    linkedIdeas: 0,
    locks: { kind: false, options: false, opens: false, closes: false },
    form: {
      kind,
      source: kind === "council_question" ? "council" : sources[1].key,
      title: "",
      titleEn: "",
      body: "",
      bodyEn: "",
      answerType: "choice",
      options: [
        { sv: "", en: "" },
        { sv: "", en: "" },
      ],
      scaleLow: "",
      scaleLowEn: "",
      scaleHigh: "",
      scaleHighEn: "",
      whatNext: "",
      whatNextEn: "",
      estSeconds: "",
      opensDate: "",
      opensTime: "",
      closesDate: deadline.date,
      closesTime: deadline.time,
    },
  };
  return <ModeratorPostFormScreen post={post} />;
}
