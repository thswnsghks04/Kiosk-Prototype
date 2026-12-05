import json
import os
from threading import Lock
from flask import Flask, jsonify, request
from kiosk_state import KioskSessionManager

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MENU_PATH = os.path.join(BASE_DIR, "data", "menu.json")
ORDERS_PATH = os.path.join(BASE_DIR, "data", "orders.json")

app = Flask(__name__, static_folder="static", static_url_path="")

_lock = Lock()
_order_counter = 0
_session = KioskSessionManager()


def load_menu():
    with open(MENU_PATH, encoding="utf-8") as f:
        return json.load(f)


def save_order_record(record: dict):
    os.makedirs(os.path.dirname(ORDERS_PATH), exist_ok=True)
    orders = []
    if os.path.exists(ORDERS_PATH):
        try:
            with open(ORDERS_PATH, encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, list):
                    orders = loaded
        except (json.JSONDecodeError, OSError):
            orders = []
    orders.append(record)
    with open(ORDERS_PATH, "w", encoding="utf-8") as f:
        json.dump(orders, f, ensure_ascii=False, indent=2)


def find_menu(menus, menu_id):
    return next((m for m in menus if m.get("id") == menu_id), None)


def find_option(menu, option_id):
    return next((o for o in menu.get("options", []) if o.get("id") == option_id), None)


def calculate_cart_total(menus, cart):
    if not isinstance(cart, list) or len(cart) == 0:
        return None, ("invalidRequest", None)

    server_total = 0
    normalized_items = []

    for line in cart:
        if not isinstance(line, dict):
            return None, ("invalidRequest", None)

        menu_id = line.get("menuId")
        menu = find_menu(menus, menu_id)
        if menu is None:
            return None, ("invalidRequest", None)

        if bool(menu.get("soldOut")):
            return None, ("soldOut", menu.get("id"))

        qty = line.get("qty", 1)
        if not isinstance(qty, int) or isinstance(qty, bool) or qty <= 0:
            return None, ("invalidRequest", None)

        option_ids = line.get("options", [])
        if not isinstance(option_ids, list):
            return None, ("invalidRequest", None)

        unit_price = int(menu.get("price", 0))
        resolved_options = []

        for option_id in option_ids:
            option = find_option(menu, option_id)
            if option is None:
                return None, ("invalidRequest", None)
            if bool(option.get("soldOut")):
                return None, ("soldOut", option.get("id"))
            unit_price += int(option.get("price", 0))
            resolved_options.append({
                "id": option.get("id"),
                "name": option.get("name"),
                "price": int(option.get("price", 0)),
            })

        line_total = unit_price * qty
        server_total += line_total
        normalized_items.append({
            "menuId": menu.get("id"),
            "name": menu.get("name"),
            "qty": qty,
            "options": resolved_options,
            "lineTotal": line_total,
        })

    return {"totalPrice": server_total, "items": normalized_items}, None


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/api/menu")
def get_menu():
    return jsonify(load_menu())


@app.get("/api/state")
def get_state():
    with _lock:
        return jsonify(_session.snapshot())


@app.post("/api/state")
def update_state():
    body = request.get_json(silent=True) or {}
    with _lock:
        _session.update(
            step=body.get("step"),
            mode=body.get("mode"),
            screen_reader=body.get("screenReader"),
            selected_menu_id=body.get("selectedMenuId"),
        )
        return jsonify(_session.snapshot())


@app.post("/api/reset")
def reset_state():
    with _lock:
        _session.reset()
        return jsonify(_session.snapshot())


@app.post("/api/order")
def post_order():
    global _order_counter

    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "invalidRequest"}), 400

    cart = body.get("cart")
    client_total = body.get("totalPrice")
    payment_method = body.get("paymentMethod", "card")

    if cart is None or client_total is None:
        return jsonify({"error": "invalidRequest"}), 400

    if not isinstance(client_total, int) or isinstance(client_total, bool) or client_total < 0:
        return jsonify({"error": "invalidRequest"}), 400

    data = load_menu()
    menus = data.get("menus", [])

    calculated, err = calculate_cart_total(menus, cart)
    if err is not None:
        err_code, item_id = err
        if err_code == "soldOut":
            return jsonify({"error": "soldOut", "itemId": item_id}), 400
        return jsonify({"error": "invalidRequest"}), 400

    if calculated["totalPrice"] != client_total:
        return jsonify({"error": "totalMismatch"}), 400

    with _lock:
        _order_counter += 1
        order_no = _order_counter
        order_record = {
            "orderNo": order_no,
            "totalPrice": calculated["totalPrice"],
            "paymentMethod": payment_method,
            "items": calculated["items"],
        }
        save_order_record(order_record)
        _session.complete_order(order_no)

    return jsonify({
        "orderNo": order_no,
        "totalPrice": calculated["totalPrice"],
        "paymentMethod": payment_method,
    })


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
    