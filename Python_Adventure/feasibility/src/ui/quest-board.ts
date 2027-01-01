/** 找國王談請託：先領謝禮，再用清單選要去哪一關；順序不拘，過了的可以再玩。 */
import type { Line } from '../engine/world.ts';
import type { QuestState, Quests } from '../map/quests.ts';

export interface QuestEvents {
  say(lines: Line[]): Promise<boolean>;
  /** 領走所有等著領的謝禮，存檔並演出 */
  pay(): Promise<void>;
  /** 四個都完成：給禮物、存檔並演出 */
  gift(): Promise<void>;
  /** 請託都完成了，也沒有人等著加入時，先閒聊一句 */
  idle(): Promise<boolean>;
  enter(level: string): void;
}

const LABELS: Record<QuestState, [state: string, button: string]> = { open: ['可以挑戰', '出發'], won: ['可以領謝禮', '再玩一次'], paid: ['已完成', '再玩一次'] };

export class QuestBoard {
  private readonly box: HTMLElement;
  private readonly quests: Quests;
  private readonly nameOf: (level: string) => string;
  private readonly events: QuestEvents;
  /** 打開過幾次，清單上方的話輪流換 */
  private opened = 0;

  constructor(box: HTMLElement, quests: Quests, nameOf: (level: string) => string, events: QuestEvents) {
    this.box = box;
    this.quests = quests;
    this.nameOf = nameOf;
    this.events = events;
  }

  /** 走到國王面前 */
  async talk(): Promise<void> {
    const { quests, events } = this;
    const { data } = quests;
    const won = data.quests.filter((q) => quests.stateOf(q.level) === 'won').length;
    if (won) {
      if (!await events.say(won > 1 ? [...data.paid, ...data.many] : data.paid)) return;
      await events.pay();
    }
    if (quests.deservesGift) {
      if (!await events.say(data.thanks)) return;
      await events.gift();
      await events.say(data.restock);
      return;
    }
    if (!won && !quests.first('open') && !await events.idle()) return;
    const level = await this.choose();
    if (level) events.enter(level);
  }

  /** 清單；回傳選了哪一關，關掉就是 null */
  private choose(): Promise<string | null> {
    const { box, quests } = this;
    box.innerHTML = `<div class="paper"><h2 class="title">國王的請託</h2>${quests.first('open') ? `<p>${quests.data.board[this.opened++ % quests.data.board.length]}</p>` : ''}<ul>${quests.data.quests.map(({ level }) => {
      const state = quests.stateOf(level);
      const [label, button] = LABELS[state];
      return `<li class="${state}"><span><b>${this.nameOf(level)}</b><small>${label}</small></span><button class="${state === 'paid' ? 'blue' : 'go title'}" data-level="${level}">${button}</button></li>`;
    }).join('')}</ul><button class="blue" data-close>離開</button></div>`;
    box.hidden = false;
    const buttons = [...box.querySelectorAll<HTMLButtonElement>('button')];
    buttons[0]!.focus();
    return new Promise((resolve) => {
      const close = (level: string | null) => {
        box.hidden = true;
        box.onkeydown = null;
        resolve(level);
      };
      for (const button of buttons) button.onclick = () => close(button.dataset.level ?? null);
      box.onkeydown = (e) => {
        if (e.key === 'Escape') close(null);
        else if (e.key === 'Tab') {
          e.preventDefault();
          buttons.at((buttons.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1)) % buttons.length)!.focus();
        }
        e.stopPropagation();
      };
    });
  }
}
