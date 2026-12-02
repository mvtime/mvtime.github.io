<template>
  <main class="inbox_item">
    <header class="modal_header">
      <h2 class="header_style modal_header_title">{{ heading }}</h2>
    </header>
    <div class="overlay_contents" ref="contents">
      <div v-if="item">
        <div class="overlay_contents_text inbox_item__title">{{ item.title }}</div>
        <div class="spaced_contents">
          <div class="styled_obj">
            <span class="styled_line__label">From:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value"
              >{{ item.agent.name
              }}<span class="inbox_item__faded" v-if="item.agent.host">
                on {{ item.agent.host }}</span
              ></span
            >
          </div>
          <div class="styled_obj">
            <span class="styled_line__label">Sent:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value"
              >{{ relative_time(item.created_at, now)
              }}<span class="inbox_item__faded" v-if="left"> · expires in {{ left }}</span></span
            >
          </div>
          <div class="styled_obj" v-if="item.task_ref">
            <span class="styled_line__label">Task:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value">
              <ClassNameChip
                :class-obj="task ? task.class_obj : null"
                :label="task ? task.name : 'View task'"
                :href="`/view/${item.task_ref}`"
                @click="
                  $event.preventDefault();
                  $router.push({
                    name: 'viewtask',
                    params: { ref: item.task_ref },
                    query: $route.query,
                  });
                "
              />
            </span>
          </div>
          <div class="styled_obj" v-if="item.body">
            <span class="styled_line__label">Details:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value md md_contents" v-html="body"></span>
          </div>
          <div class="styled_obj" v-for="line in context" :key="line.key">
            <span class="styled_line__label">{{ line.label }}:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value md mono inbox_item__context">{{ line.value }}</span>
          </div>
          <div class="styled_obj" v-if="status != 'pending'">
            <span class="styled_line__label">Status:</span>
            <span class="styled_line__separator"></span>
            <span class="styled_line__value">{{ outcome }}</span>
          </div>
        </div>
        <div class="inbox_item__answer" v-if="item.kind == 'question' && status == 'pending'">
          <div class="styled_line_links" v-if="item.choices" role="group" aria-label="Answers">
            <button
              type="button"
              class="styled_line_links__link inbox_item__choice"
              v-for="(choice, index) in item.choices"
              :key="choice"
              :class="{ active: choice == picked }"
              :aria-pressed="choice == picked"
              :title="`Press ${index + 1}`"
              @click="pick(choice)"
            >
              {{ choice }}
            </button>
          </div>
          <div class="inputs_row" v-if="item.allow_text">
            <textarea
              class="styled_input styled_textarea"
              v-model="written"
              ref="answer"
              aria-label="Your answer"
              :placeholder="item.choices ? 'Or write your own answer' : 'Your answer'"
              @input="picked = ''"
              @keydown.enter.exact.prevent="respond({ answer })"
            ></textarea>
          </div>
        </div>
        <div
          class="overlay_contents_text inbox_item__extra"
          v-if="item.kind == 'question' && $store.is_teacher"
        >
          Want to keep track of this?
          <span class="button_pointer_text click-action" @click="add_as_task">Add it as a task</span>
        </div>
      </div>
      <img alt="Loading Icon" class="loading_icon" v-else />
    </div>
    <div class="bottom_actions">
      <button class="close_action click_escape" @click="$emit('close')">Close</button>
      <div class="flex_spacer"></div>
      <template v-if="item && status == 'pending'">
        <button
          v-if="item.kind == 'approval'"
          class="secondary_styled"
          :class="{ loading_bg: loading == 'deny' }"
          :disabled="!!loading"
          @click="respond({ decision: 'deny' })"
        >
          Deny
        </button>
        <button
          v-if="item.kind == 'approval'"
          class="continue_action click_ctrlenter"
          :class="{ loading_bg: loading == 'approve' }"
          :disabled="!!loading"
          @click="respond({ decision: 'approve' })"
        >
          Approve
        </button>
        <button
          v-else-if="item.kind == 'question'"
          class="continue_action click_ctrlenter"
          :class="{ loading_bg: loading }"
          :disabled="!!loading || !answer"
          @click="respond({ answer })"
        >
          Send answer
        </button>
        <button
          v-else
          class="continue_action click_ctrlenter"
          :class="{ loading_bg: loading }"
          :disabled="!!loading"
          @click="respond({})"
        >
          Mark seen
        </button>
      </template>
      <button
        v-else
        class="continue_action click_ctrlenter"
        @click="$router.push({ name: 'inbox', query: $route.query })"
      >
        All requests
      </button>
    </div>
  </main>
</template>

<script>
/**
 * @file InboxItem.vue
 * @description Shows one agent request, and lets the user approve / deny it or answer the question
 * @module views/Portal/InboxItem
 */
import smoothReflow from "vue-smooth-reflow";
import showdown from "showdown";
import ClassNameChip from "@/components/Portal/ClassNameChip.vue";
import { cleanHtml, effectiveStatus, relativeTime, statusText, timeLeft } from "@/common/inbox";
import { ErrorToast, SuccessToast, WarningToast } from "@svonk/util";
import "@/assets/style/overlay.css";
import "@/assets/style/markdown.css";
let converter = new showdown.Converter();
export default {
  name: "InboxItem",
  emits: ["close"],
  components: { ClassNameChip },
  mixins: [smoothReflow],
  data() {
    return {
      fetched: null,
      picked: "",
      written: "",
      loading: false,
      now: Date.now(),
      timer: null,
      shortcuts: [
        { key: "A", description: "Approve request" },
        { key: "D", description: "Deny request" },
        { key: "1-6", description: "Pick an answer" },
        { key: "J", description: "Next pending request" },
        { key: "K", description: "Previous pending request" },
      ],
    };
  },
  computed: {
    id() {
      return this.$route.params.id;
    },
    item() {
      return (this.$store.inbox || []).find((item) => item.id == this.id) || this.fetched;
    },
    status() {
      return this.item ? effectiveStatus(this.item, this.now) : null;
    },
    heading() {
      return (
        { approval: "Approval request", question: "Agent question", notice: "Agent notice" }[
          this.item?.kind
        ] || "Agent request"
      );
    },
    left() {
      return this.status == "pending" ? timeLeft(this.item.expires_at, this.now) : null;
    },
    answer() {
      return this.written.trim() || this.picked;
    },
    task() {
      return this.$store.inbox_task(this.item?.task_ref);
    },
    body() {
      return cleanHtml(converter.makeHtml(this.item.body));
    },
    context() {
      const labels = { project: "Project", cwd: "Directory", tool: "Tool", command: "Command" };
      return Object.keys(labels)
        .filter((key) => this.item.context?.[key])
        .map((key) => ({ key, label: labels[key], value: this.item.context[key] }));
    },
    outcome() {
      const item = this.item;
      if (this.status == "expired") {
        return item.kind == "approval"
          ? "Expired, so your agent treated it as denied"
          : "Expired without a response";
      }
      if (this.status == "cancelled") return "Cancelled by your agent";
      const answer = item.response?.answer ? ` "${item.response.answer}"` : "";
      const via = item.responded_via == "notification" ? " from a notification" : "";
      const when = item.responded_at ? `, ${relativeTime(item.responded_at, this.now)}` : "";
      return `${statusText(this.status)}${answer}${via}${when}`;
    },
    /** Other pending requests, for moving on after answering */
    pending() {
      return this.$store.inbox_pending;
    },
  },
  mounted() {
    this.$smoothReflow({
      el: this.$refs.contents,
      hideOverflow: true,
      childTransitions: true,
    });
    this.timer = setInterval(() => (this.now = Date.now()), 1000);
    window.addEventListener("keydown", this.handle_key);
    this.$shortcuts.register_all(this.shortcuts, "Inbox Request");
    this.get_item();
  },
  beforeUnmount() {
    clearInterval(this.timer);
    window.removeEventListener("keydown", this.handle_key);
    this.$shortcuts.remove_tag("Inbox Request");
  },
  methods: {
    relative_time: relativeTime,
    get_item() {
      if (this.item) return;
      this.$store
        .get_inbox_item(this.id)
        .then((item) => {
          if (item) {
            this.fetched = item;
          } else {
            new WarningToast("Couldn't find that request", 2000);
            this.$emit("close");
          }
        })
        .catch((err) => {
          new ErrorToast("Error getting request", err, 2000);
          this.$status.error("📥 Error getting inbox item", err);
          this.$emit("close");
        });
    },
    respond(input) {
      if (this.loading || this.status != "pending") return;
      this.loading = input.decision || true;
      this.$store
        .respond_inbox(this.id, input)
        .then(() => {
          new SuccessToast(
            input.decision == "approve"
              ? "Approved, your agent can continue"
              : input.decision == "deny"
              ? "Denied, we'll let your agent know"
              : input.answer
              ? "Answer sent to your agent"
              : "Marked as seen",
            2000
          );
          this.loading = false;
          this.next_pending();
        })
        .catch((err) => {
          this.loading = false;
          new ErrorToast("Couldn't send your response", err, 2500);
          this.$status.error("📥 Couldn't respond to inbox item", err);
        });
    },
    next_pending() {
      const next = this.pending.find((item) => item.id != this.id);
      if (next) {
        this.$router.replace({ name: "inboxitem", params: { id: next.id }, query: this.$route.query });
      } else {
        this.$emit("close");
      }
    },
    step(change) {
      const list = this.pending;
      const index = list.findIndex((item) => item.id == this.id);
      const next = list[index + change] || (index == -1 ? list[0] : null);
      if (next) {
        this.$router.replace({ name: "inboxitem", params: { id: next.id }, query: this.$route.query });
      }
    },
    pick(choice) {
      this.picked = this.picked == choice ? "" : choice;
      this.written = "";
    },
    add_as_task() {
      this.$router.push({
        name: "newtask",
        query: { ...this.$route.query, name: this.item.title },
      });
    },
    handle_key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !this.item) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) return;
      const key = e.key.toLowerCase();
      const pending = this.status == "pending";
      if (key == "j" || key == "k") {
        this.step(key == "j" ? 1 : -1);
      } else if (pending && this.item.kind == "approval" && (key == "a" || key == "d")) {
        this.respond({ decision: key == "a" ? "approve" : "deny" });
      } else if (pending && this.item.choices?.[Number(key) - 1]) {
        this.pick(this.item.choices[Number(key) - 1]);
      } else {
        return;
      }
      e.preventDefault();
    },
  },
  watch: {
    id() {
      this.fetched = null;
      this.picked = "";
      this.written = "";
      this.get_item();
    },
  },
};
</script>

<style scoped>
.inbox_item__title {
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}
.spaced_contents {
  margin-bottom: 0;
}
.inbox_item__faded {
  opacity: 0.6;
  font-weight: 400;
}
.styled_obj:has(.md_contents) {
  align-items: flex-start;
}
.styled_line__value.md_contents {
  white-space: normal;
}
.styled_line__value.md_contents :deep(p + p),
.styled_line__value.md_contents :deep(p + ul) {
  margin-top: 0.5em;
}
.inbox_item__context {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.inbox_item__answer {
  margin-top: var(--padding-overlay);
}
.inbox_item__answer .inputs_row {
  margin-bottom: 0;
}
.inbox_item__answer .styled_line_links + .inputs_row {
  margin-top: calc(var(--padding-overlay) / 2);
}
.inbox_item__choice {
  flex-grow: 0;
  border: none;
  color: var(--color-on-overlay-input);
  font-family: inherit;
  cursor: pointer;
  height: var(--height-overlay-secondary-input);
  line-height: var(--height-overlay-secondary-input);
  padding: 0 calc(var(--padding-overlay-link) * 2);
  background-color: var(--color-overlay-input);
  font-size: 14px;
  user-select: none;
}
.inbox_item__choice:hover {
  background-color: var(--color-overlay-link-hover);
}
.inbox_item__choice:focus-visible {
  outline: solid 2px var(--color-overlay-border);
}
.inbox_item__choice.active {
  background-color: var(--color-theme);
  color: var(--color-theme-accent);
}
@media (max-width: 500px) {
  .inbox_item__choice {
    height: var(--height-overlay-input);
    line-height: var(--height-overlay-input);
  }
}
.inbox_item__extra {
  margin-top: var(--padding-overlay);
  opacity: 0.8;
}
.bottom_actions > .secondary_styled:not([disabled]) {
  color: var(--color-on-overlay-input);
}
.loading_icon {
  max-height: 150px;
  min-width: 100%;
}
</style>
