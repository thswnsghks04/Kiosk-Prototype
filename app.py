# app.py -- 담당 1: 서버·데이터 (초안)
#
# 책임: 메뉴 제공, 주문 기록, 검증 (품절/금액 확인).
# 하지 않는 일: 화면 로직.
#
# 이 파일은 담당 2가 전체 흐름을 테스트할 수 있도록 만든 "동작하는 초안"입니다.
# 담당 1이 다듬어 주세요 (저장 방식, 검증 로직 보강 등).

import json
import os
from flask import Flask, jsonify, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MENU_PATH = os.path.join(BASE_DIR, "data", "menu.json")

app = Flask(__name__, static_folder="static", static_url_path="")

_order_counter = 0


def load_menu():
    with open(MENU_PATH, encoding="utf-8") as f:
        return json.load(f)


def find_menu(menus, menu_id):
    return next((m for m in menus if m["id"] == menu_id), None)


def find_option(menu, option_id):
    return next((o for o in menu["options"] if o["id"] == option_id), None)


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/menu")
def get_menu():
    return jsonify(load_menu())


@app.post("/api/order")
def post_order():
    global _order_counter

    body = request.get_json(silent=True) or {}
    cart = body.get("cart")
    client_total = body.get("totalPrice")

    if cart is None or client_total is None:
        return jsonify({"error": "invalidRequest"}), 400

    data = load_menu()
    menus = data["menus"]

    server_total = 0

    for line in cart:
        menu = find_menu(menus, line.get("menuId"))
        if menu is None:
            return jsonify({"error": "invalidRequest"}), 400
        if menu["soldOut"]:
            return jsonify({"error": "soldOut", "itemId": menu["id"]}), 400

        line_total = menu["price"]

        for option_id in line.get("options", []):
            option = find_option(menu, option_id)
            if option is None:
                return jsonify({"error": "invalidRequest"}), 400
            if option["soldOut"]:
                return jsonify({"error": "soldOut", "itemId": option["id"]}), 400
            line_total += option["price"]

        qty = line.get("qty", 1)
        server_total += line_total * qty

    if server_total != client_total:
        return jsonify({"error": "totalMismatch"}), 400

    _order_counter += 1
    return jsonify({"orderNo": _order_counter})


if __name__ == "__main__":
    # host="0.0.0.0"으로 열어야 같은 와이파이의 스마트폰에서 접속 테스트가 가능합니다.
    app.run(host="0.0.0.0", port=5000, debug=True)
