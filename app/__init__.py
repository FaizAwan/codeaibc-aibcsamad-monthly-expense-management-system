"""Flask application factory."""
import logging
import os
from flask import Flask, send_from_directory, jsonify, request
from flask_cors import CORS
from config import Config
from .extensions import db


def create_app(config_class=Config):
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    static_dir = os.path.join(root, "static")
    app = Flask(__name__, static_folder=static_dir, static_url_path="/static")
    app.config.from_object(config_class)
    logging.basicConfig(level=logging.INFO)

    db.init_app(app)
    CORS(app, supports_credentials=True)

    # Importing the model and blueprint modules here guarantees they are loaded
    # and their routes/tables are registered before create_all() runs.
    from .models import User, Category, Transaction, Budget, SavingsGoal  # noqa: F401
    from .auth import auth_bp
    from .api import api_bp
    from .admin import admin_bp
    from . import analytics  # noqa: F401  (loaded explicitly; used by api.py)

    app.register_blueprint(auth_bp, url_prefix="/api/auth")
    app.register_blueprint(api_bp, url_prefix="/api")
    app.register_blueprint(admin_bp, url_prefix="/api/admin")

    @app.route("/")
    def index():
        return send_from_directory(static_dir, "index.html")

    @app.errorhandler(404)
    def not_found(e):
        if request.path.startswith("/api/"):
            return jsonify(error="Not found"), 404
        return send_from_directory(static_dir, "index.html")

    @app.errorhandler(500)
    def server_error(e):
        logging.exception("Server error")
        return jsonify(error="Internal server error"), 500

    with app.app_context():
        db.create_all()

    return app