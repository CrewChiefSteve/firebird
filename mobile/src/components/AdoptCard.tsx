import { router } from "expo-router";
import { api } from "@convex/_generated/api";
import { useQ } from "@/lib/data";
import { F, useColors } from "@/lib/theme";
import { isOpenPart } from "@/lib/site";
import { Btn, Card, H2, Label, P } from "./ui";

/** The "Adopt a part" call to action, on the home screen and at the end of every build log post. */
export function AdoptCard() {
  const c = useColors();
  const parts = useQ(api.parts.publicList);
  if (!parts || parts.length === 0) return null;
  const open = parts.filter(isOpenPart).length;
  return (
    <Card style={{ backgroundColor: c.paper, gap: 10 }}>
      <Label>Adopt a part</Label>
      <H2 style={{ fontFamily: F.disp, fontSize: 28 }}>
        {open > 0 ? `${open} part${open === 1 ? "" : "s"} still need${open === 1 ? "s" : ""} a sponsor` : "Every listed part has a sponsor"}
      </H2>
      <P style={{ color: c.ink2 }}>Ball joints, bushings, tie rods. Real parts with real prices, going on the car as the build moves along. Pick one and we’ll put your name on it when it goes on.</P>
      <Btn title="See the list →" kind="gold" onPress={() => router.push("/adopt")} />
    </Card>
  );
}
