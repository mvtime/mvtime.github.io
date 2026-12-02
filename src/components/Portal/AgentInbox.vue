<template>
  <div class="agent_inbox" v-if="items.length">
    <h5>
      <router-link :to="{ name: 'inbox', query: $route.query }" class="agent_inbox__title"
        >Inbox</router-link
      >
      <span class="agent_inbox__count" :aria-label="`${items.length} waiting`">{{ items.length }}</span>
    </h5>
    <hr class="agent_inbox_hr" />
    <transition-group class="requests_container" name="upcoming-group" tag="div">
      <a
        class="task_card requests_container_request"
        v-for="item of items.slice(0, 3)"
        :key="item.id"
        :class="{ urgent: item.priority == 'high' }"
        :href="`/portal/inbox/${item.id}`"
        @click="
          $event.preventDefault();
          show_item(item);
        "
      >
        <div class="task_card_icon">
          <div class="task_card_icon_container">
            <div class="task_card_icon_container__img agent_inbox__icon" :class="item.kind"></div>
          </div>
        </div>
        <div class="task_card_details">
          <div class="task_card_details__title">{{ item.title }}</div>
          <div class="task_card_details__extended">
            <span class="task_card_details__extended__date">{{ item.agent.name }}</span>
            &nbsp;|&nbsp;
            <span class="task_card_details__extended__type">{{ status(item) }}</span>
          </div>
        </div>
      </a>
    </transition-group>
  </div>
</template>

<script>
import { isPending, timeLeft } from "@/common/inbox";
export default {
  name: "AgentInbox",
  data() {
    return {
      now: Date.now(),
      timer: null,
      kind_text: {
        approval: "Needs approval",
        question: "Has a question",
        notice: "Sent a notice",
      },
    };
  },
  computed: {
    items() {
      return (this.$store.inbox || []).filter((item) => isPending(item, this.now));
    },
  },
  mounted() {
    this.timer = setInterval(() => (this.now = Date.now()), 1000);
  },
  beforeUnmount() {
    clearInterval(this.timer);
  },
  methods: {
    status(item) {
      const text = item.priority == "high" ? "Urgent" : this.kind_text[item.kind];
      if (!item.expires_at) return text;
      const minutes = Math.ceil((item.expires_at - this.now) / 60000);
      return `${text} · ${minutes < 60 ? `${minutes}m` : timeLeft(item.expires_at, this.now)} left`;
    },
    show_item(item) {
      this.$router.push({ name: "inboxitem", params: { id: item.id }, query: this.$route.query });
    },
  },
};
</script>

<style scoped>
/* list transitions */
.upcoming-group-move {
  transition: transform 0.2s ease-out;
}
.upcoming-group-enter-active {
  animation: slide-in 0.2s ease-out;
}
.upcoming-group-leave-active {
  animation: slide-out 0.2s ease-out;
}
@keyframes slide-in {
  0% {
    scale: 0.8;
    opacity: 0;
    margin-bottom: -50px;
  }
  100% {
    scale: 1;
    opacity: 1;
    margin-bottom: 0;
  }
}
@keyframes slide-out {
  0% {
    scale: 1;
    opacity: 1;
    margin-bottom: 0;
  }
  100% {
    scale: 0.8;
    opacity: 0;
    margin-bottom: -50px;
  }
}

.agent_inbox {
  width: 100%;
  flex-shrink: 0;
  padding-bottom: var(--padding-sidebar);
}
h5 {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: 0.015rem;
  line-height: 27px;
  text-align: center;
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
}
.agent_inbox__title {
  color: inherit;
}
.agent_inbox__count {
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 1000px;
  background-color: var(--color-theme);
  color: var(--color-theme-accent);
  font-size: 12px;
  font-weight: 700;
  line-height: 22px;
}
.agent_inbox_hr {
  margin: 5px 0;
  border: none;
  border-top: 2px solid var(--color-task-separator);
}
.requests_container {
  display: flex;
  flex-flow: column nowrap;
  gap: 10px;
  margin-top: 10px;
}
.requests_container_request {
  flex: 0 0 40px;
  height: 40px;
  margin: 0;
  cursor: pointer;
  user-select: none;
  transform-origin: top center;
}
.requests_container_request.urgent {
  --color-calendar-task: var(--color-on-overlay-link-remove-hover);
}
.agent_inbox__icon.approval {
  background-image: url(@/assets/img/general/portal/inbox/approval.png);
  background-image: url(@/assets/img/general/portal/inbox/approval.svg);
}
.agent_inbox__icon.question {
  background-image: url(@/assets/img/general/portal/inbox/question.png);
  background-image: url(@/assets/img/general/portal/inbox/question.svg);
}
.agent_inbox__icon.notice {
  background-image: url(@/assets/img/general/portal/inbox/notice.png);
  background-image: url(@/assets/img/general/portal/inbox/notice.svg);
}
</style>
