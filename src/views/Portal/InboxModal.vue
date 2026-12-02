<template>
  <div class="inbox">
    <header class="modal_header">
      <h2 class="header_style modal_header_title">Agent inbox</h2>
    </header>
    <div class="overlay_contents" ref="contents">
      <div v-if="items.length" class="spaced_contents inbox_list">
        <a
          class="styled_obj inbox_row"
          v-for="(item, index) in items"
          :key="item.id"
          :class="{ selected: index == selected, resolved: status_of(item) != 'pending' }"
          :href="`/portal/inbox/${item.id}`"
          @click="
            $event.preventDefault();
            open_item(item);
          "
          @mouseenter="selected = index"
        >
          <span class="styled_line__label desktop_only">{{ kind_text[item.kind] }}</span>
          <span class="styled_line__separator desktop_only"></span>
          <span class="styled_line__value inbox_row__value">
            <span class="inbox_row__title">{{ item.title }}</span>
            <span class="inbox_row__meta"
              ><span class="mobile_only">{{ kind_text[item.kind] }} · </span>{{ item.agent.name }} · {{ relative_time(item.created_at, now) }}</span
            >
          </span>
          <span
            class="button_pointer_text inbox_row__status"
            :class="{ waiting: status_of(item) == 'pending', urgent: item.priority == 'high' }"
            :title="item.priority == 'high' && status_of(item) == 'pending' ? 'Urgent' : null"
            >{{
              status_of(item) == "pending"
                ? time_left(item.expires_at, now) || (item.kind == "notice" ? "Unread" : "Waiting")
                : status_text(status_of(item))
            }}</span
          >
        </a>
      </div>
      <div v-else class="overlay_contents_text">
        <b>You're all caught up!</b> When one of your agents needs an approval or has a question,
        it'll show up here and on your devices.
        <br /><br />
        Open your
        <span
          class="button_pointer_text button_pointer_icon click-action"
          @click="$router.push({ name: 'settings', query: $route.query })"
        >
          <div class="settings_icon icon"></div>
          Settings
        </span>
        to connect an agent or turn on notifications.
      </div>
    </div>
    <div class="bottom_actions">
      <button class="close_action click_escape" @click="$emit('close')">Close</button>
      <div class="flex_spacer"></div>
      <button
        class="continue_action click_ctrlenter"
        v-if="items.length"
        @click="open_item(items[selected])"
      >
        Open
      </button>
    </div>
  </div>
</template>

<script>
/**
 * @file InboxModal.vue
 * @description Lists the approvals, questions and notices sent by the user's agents
 * @module views/Portal/InboxModal
 */
import smoothReflow from "vue-smooth-reflow";
import { effectiveStatus, relativeTime, statusText, timeLeft } from "@/common/inbox";
import "@/assets/style/overlay.css";
export default {
  name: "InboxModal",
  emits: ["close"],
  mixins: [smoothReflow],
  data() {
    return {
      selected: 0,
      now: Date.now(),
      timer: null,
      kind_text: {
        approval: "Approval",
        question: "Question",
        notice: "Notice",
      },
      shortcuts: [
        { key: "J or ArrowDown", description: "Next request" },
        { key: "K or ArrowUp", description: "Previous request" },
        { key: "Enter", description: "Open request" },
      ],
    };
  },
  computed: {
    /** Pending first (soonest to expire on top), then everything else newest first */
    items() {
      const items = [...(this.$store.inbox || [])];
      const pending = items.filter((item) => effectiveStatus(item, this.now) == "pending");
      pending.sort((a, b) => (a.expires_at || Infinity) - (b.expires_at || Infinity));
      return [...pending, ...items.filter((item) => !pending.includes(item))];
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
    this.$shortcuts.register_all(this.shortcuts, "Inbox");
  },
  beforeUnmount() {
    clearInterval(this.timer);
    window.removeEventListener("keydown", this.handle_key);
    this.$shortcuts.remove_tag("Inbox");
  },
  methods: {
    relative_time: relativeTime,
    time_left: timeLeft,
    status_text: statusText,
    status_of(item) {
      return effectiveStatus(item, this.now);
    },
    open_item(item) {
      if (!item) return;
      this.$router.push({ name: "inboxitem", params: { id: item.id }, query: this.$route.query });
    },
    handle_key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || !this.items.length) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) return;
      if (e.key == "j" || e.key == "ArrowDown") {
        this.selected = Math.min(this.selected + 1, this.items.length - 1);
      } else if (e.key == "k" || e.key == "ArrowUp") {
        this.selected = Math.max(this.selected - 1, 0);
      } else if (e.key == "Enter") {
        this.open_item(this.items[this.selected]);
      } else {
        return;
      }
      e.preventDefault();
      this.$el.querySelectorAll(".inbox_row")[this.selected]?.scrollIntoView({ block: "nearest" });
    },
  },
};
</script>

<style scoped>
.inbox_list {
  margin-top: 0;
  margin-bottom: 0;
}
.inbox_row {
  color: inherit;
  font-weight: inherit;
  cursor: pointer;
  user-select: none;
  outline: solid 2px transparent;
  transition: outline-color 0.1s ease-out, opacity 0.1s ease-out;
}
.inbox_row.selected,
.inbox_row:focus-visible {
  outline-color: var(--color-overlay-border);
}
.inbox_row.resolved {
  opacity: 0.7;
}
.inbox_row.resolved.selected {
  opacity: 0.85;
}
.inbox_row__value {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-flow: column nowrap;
  white-space: nowrap;
}
.inbox_row__title,
.inbox_row__meta {
  overflow: hidden;
  text-overflow: ellipsis;
}
.inbox_row__meta {
  opacity: 0.6;
  font-size: 12px;
  font-weight: 400;
}
.inbox_row__status {
  flex: 0 0 auto;
  margin-left: calc(var(--padding-overlay) / 2);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.inbox_row__status.waiting {
  background-color: var(--color-theme-alt);
  opacity: 1;
}
.inbox_row__status.waiting.urgent {
  background-color: var(--color-overlay-link-remove-hover);
  color: var(--color-on-overlay-link-remove-hover);
}
.button_pointer_icon .icon {
  filter: var(--filter-icon);
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
}
</style>
