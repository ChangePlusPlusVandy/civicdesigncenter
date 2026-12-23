import type { TeacherProjection } from "@cs/engine";
import type { Act } from "../../useNotices";
import type { Live } from "../../useRoom";

export type TeacherLive = Live<TeacherProjection>;
export type TabProps = { live: TeacherLive; act: Act };
