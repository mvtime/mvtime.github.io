<template>
  <div class="inbox_settings">
    <p class="inbox_settings__text">
      Your agents can ask for approvals and answers in your
      <span
        class="button_pointer_text click-action"
        @click="$router.push({ name: 'inbox', query: $route.query })"
        >Agent inbox</span
      >, and we'll notify your devices when they do.
    </p>
    <div class="inline_toggle">
      <ToggleBar
        class="click-action"
        :value="enabled_here"
        :disabled="support != 'supported' && !enabled_here"
        @update="toggle_push"
        :loads="true"
      />
      &nbsp;
      <span
        >Notifications <b>{{ enabled_here ? "enabled" : "disabled" }}</b> on this device</span
      >
    </div>
    <div class="overlay_contents_section_details" v-if="support_text">{{ support_text }}</div>
    <div class="inputs_row inbox_settings__devices">
      <div class="styled_input styled_links_box">
        <div class="styled_links_display">
          <span v-if="!devices.length" class="placeholder">{{
            loading ? "Loading your devices..." : "No devices get notifications yet"
          }}</span>
          <div v-else class="styled_line_links">
            <div
              class="styled_line_links__account"
              v-for="device in devices"
              :key="device.token"
              :class="{ active: device.token == current_token }"
            >
              <div
                class="styled_line_links__remove"
                @click="remove_device(device)"
                title="Remove Device"
              >
                <div class="remove_icon"></div>
              </div>
              <div class="styled_line_links__email">
                {{ device.device }}{{ device.token == current_token ? " (this device)" : "" }}
              </div>
            </div>
          </div>
        </div>
        <hr class="styled_links_separator" />
        <div class="styled_links_add">
          <input class="styled_links_add__text" readonly :value="uid" title="Your account ID" />
          <button class="styled_links_add__action" @click="copy(uid, 'account ID')">Copy</button>
        </div>
        <div class="styled_links_add">
          <input class="styled_links_add__text" readonly :value="mcp_url" title="MCP server URL" />
          <button class="styled_links_add__action" @click="copy(mcp_url, 'MCP URL')">Copy</button>
        </div>
      </div>
    </div>
    <div class="overlay_contents_section_details">
      To connect an agent, point its MCP client at the URL above with your account ID, or set up
      the command line helper:
    </div>
    <div class="inbox_settings__snippet" @click="copy(setup_command, 'setup command')">
      {{ setup_command }}
    </div>
    <div class="overlay_contents_section_details">
      Want to check it works?
      <span
        class="button_pointer_text click-action"
        :class="{ loading_bg: sending }"
        @click="send_test"
        >Send a test notification</span
      >
    </div>
  </div>
</template>

<script>
import ToggleBar from "@/components/ToggleBar.vue";
import { apiFetch } from "@/common/apiFetch";
import {
  currentPushToken,
  enablePush,
  listPushDevices,
  pushSupport,
  removePushDevice,
} from "@/firebase/push";
import { SuccessToast, ErrorToast } from "@svonk/util";
export default {
  name: "InboxSettings",
  components: {
    ToggleBar,
  },
  data() {
    return {
      support: null,
      devices: [],
      current_token: currentPushToken(),
      loading: true,
      sending: false,
    };
  },
  computed: {
    uid() {
      return this.$store.active_ref?.id || "";
    },
    mcp_url() {
      return `https://${this.$env.VUE_APP_BRAND_DOMAIN__API}/mcp`;
    },
    setup_command() {
      return `tt-inbox setup --uid ${this.uid} --api https://${this.$env.VUE_APP_BRAND_DOMAIN__API}`;
    },
    enabled_here() {
      return !!this.current_token && this.devices.some((device) => device.token == this.current_token);
    },
    support_text() {
      if (this.enabled_here) return "";
      return {
        install: `On iPhone and iPad, first add ${this.$env.VUE_APP_BRAND_NAME_SHORT} to your Home Screen (Share, then Add to Home Screen) and open it from there`,
        denied: "Notifications are blocked for this site; allow them in your browser's settings first",
        unsupported: "This browser can't receive push notifications",
      }[this.support];
    },
  },
  mounted() {
    pushSupport().then((support) => (this.support = support));
    this.load_devices();
  },
  methods: {
    load_devices() {
      if (!this.uid) return;
      return listPushDevices(this.uid)
        .then((devices) => {
          this.devices = devices;
          this.loading = false;
        })
        .catch((err) => {
          this.loading = false;
          this.$status.error("🔔 Couldn't load push devices", err);
        });
    },
    toggle_push(on) {
      (on
        ? enablePush(this.uid).then(() => "You'll get agent notifications on this device")
        : removePushDevice(this.uid, this.current_token).then(
            () => "You won't get agent notifications here anymore"
          )
      )
        .then((message) => {
          this.current_token = currentPushToken();
          new SuccessToast(message, 2000);
          return this.load_devices();
        })
        .catch((err) => {
          this.current_token = currentPushToken();
          new ErrorToast("Couldn't change notifications", err, 3000);
          this.$status.error("🔔 Couldn't toggle push", err);
          pushSupport().then((support) => (this.support = support));
        });
    },
    remove_device(device) {
      removePushDevice(this.uid, device.token)
        .then(() => {
          this.current_token = currentPushToken();
          this.devices = this.devices.filter((entry) => entry.token != device.token);
          new SuccessToast(`Removed ${device.device}`, 2000);
        })
        .catch((err) => {
          new ErrorToast("Couldn't remove that device", err, 2000);
        });
    },
    copy(text, label) {
      navigator.clipboard
        .writeText(text)
        .then(() => new SuccessToast(`Copied your ${label}`, 1500))
        .catch((err) => new ErrorToast(`Couldn't copy your ${label}`, err, 2000));
    },
    send_test() {
      if (this.sending) return;
      this.sending = true;
      apiFetch("/api/v1/me/inbox", {
        method: "POST",
        body: {
          kind: "notice",
          title: "Test notification",
          body: `If you can see this, ${this.$env.VUE_APP_BRAND_NAME_SHORT} can reach you here.`,
          agent: { name: this.$env.VUE_APP_BRAND_NAME_SHORT, kind: "app" },
        },
      })
        .then(() => {
          this.sending = false;
          new SuccessToast("Sent! It should show up in a few seconds", 2000);
        })
        .catch((err) => {
          this.sending = false;
          new ErrorToast("Couldn't send a test notification", err, 2500);
        });
    },
  },
};
</script>

<style scoped>
.inbox_settings__text {
  margin: 0;
  margin-bottom: 0.5em;
}
.inline_toggle {
  line-height: 1.75;
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
}
.inbox_settings__devices {
  margin-bottom: 0;
}
.inbox_settings__devices .styled_line_links {
  gap: 10px;
}
.inbox_settings__devices .styled_links_add + .styled_links_add {
  margin-top: calc(var(--padding-overlay) / 2);
}
.inbox_settings__devices .styled_links_add__text {
  flex: 1 1 auto;
  width: 0;
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
}
.styled_links_add__action {
  cursor: pointer;
}
.remove_icon {
  filter: var(--filter-icon);
  background-image: url(@/assets/img/general/portal/remove.png);
  background-image: url(@/assets/img/general/portal/remove.svg);
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
}
.inbox_settings__snippet {
  margin-top: 0.5em;
  padding: var(--padding-overlay-secondary-input);
  border-radius: var(--radius-overlay-input);
  background-color: var(--color-overlay-input);
  color: var(--color-on-overlay-input);
  font-family: "Roboto Mono", monospace;
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  cursor: copy;
}
.overlay_contents_section_details {
  margin-top: 0.5em;
  opacity: 0.8;
  font-size: 0.9em;
  line-height: 1.5em;
}
</style>
