from dataclasses import dataclass, field
from typing import Optional


STEPS_6 = [
    "01_START",
    "02_MENU",
    "03_OPTION",
    "04_CART",
    "05_PAYMENT",
    "06_COMPLETE",
]


@dataclass
class KioskSessionManager:
    step: str = "01_START"
    mode: str = "NORMAL"
    screen_reader: bool = False
    selected_menu_id: Optional[str] = None
    last_order_no: Optional[int] = None
    history: list[str] = field(default_factory=lambda: ["01_START"])

    def reset(self):
        self.step = "01_START"
        self.mode = "NORMAL"
        self.screen_reader = False
        self.selected_menu_id = None
        self.last_order_no = None
        self.history = ["01_START"]

    def update(
        self,
        step: Optional[str] = None,
        mode: Optional[str] = None,
        screen_reader: Optional[bool] = None,
        selected_menu_id: Optional[str] = None,
    ):
        if step in STEPS_6 and step != self.step:
            self.step = step
            self.history.append(step)
        if mode in ("NORMAL", "VOICE"):
            self.mode = mode
        if isinstance(screen_reader, bool):
            self.screen_reader = screen_reader
        if selected_menu_id is not None:
            self.selected_menu_id = selected_menu_id

    def complete_order(self, order_no: int):
        self.last_order_no = order_no
        self.step = "06_COMPLETE"
        self.history.append("06_COMPLETE")

    def snapshot(self) -> dict:
        return {
            "step": self.step,
            "mode": self.mode,
            "screenReader": self.screen_reader,
            "selectedMenuId": self.selected_menu_id,
            "lastOrderNo": self.last_order_no,
            "steps": STEPS_6,
        }
        