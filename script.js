
let chats = [];
let currentChat = [];

const messages = document.getElementById("messages");
const input = document.getElementById("messageInput");
const welcome = document.getElementById("welcome");
const history = document.getElementById("history");

let username = localStorage.getItem("locaName") || "";

function updateGreeting() {
    document.getElementById("helloName").textContent =
        username ? ", " + username : "";
    document.getElementById("profileName").textContent =
        username || "Your account";
}

function changeName() {
    const name = prompt("What should LOCA call you?");
    if (name && name.trim()) {
        username = name.trim();
        localStorage.setItem("locaName", username);
        updateGreeting();
    }
}

function addMessage(text, type) {
    const div = document.createElement("div");
    div.className = "message " +
        (type === "user" ? "user-message" : "bot-message");
    div.textContent = text;
    messages.appendChild(div);
    currentChat.push({ text, type });
    document.getElementById("chatArea").scrollTop =
        document.getElementById("chatArea").scrollHeight;
}


async function sendMessage(text) {
    if (!text.trim()) return;

    welcome.style.display = "none";
    addMessage(text, "user");
    input.value = "";

    const loading = document.createElement("div");
    loading.className = "message bot-message";
    loading.textContent = "LOCA is thinking...";
    messages.appendChild(loading);

    try {
        const response = await fetch("http://127.0.0.1:5000/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ message: text })
        });

        const data = await response.json();
        loading.remove();

        if (!response.ok) {
            throw new Error(data.error || "Something went wrong");
        }

        addMessage(data.reply, "bot");
    } catch (error) {
        loading.remove();
        addMessage(
            "I couldn't connect to my AI brain. Please check that the backend is running.",
            "bot"
        );
        console.error(error);
    }

    updateHistory(text);
}


function updateHistory(text) {
    const button = document.createElement("button");
    button.textContent = text;
    button.onclick = () => {
        messages.innerHTML = "";
        welcome.style.display = "none";
        addMessage(text, "user");
        addMessage("This is a preview of your saved chat.", "bot");
    };
    history.prepend(button);
}

document.getElementById("chatForm").addEventListener("submit", function(e) {
    e.preventDefault();
    sendMessage(input.value);
});

function suggest(text) {
    sendMessage(text);
}

function newChat() {
    messages.innerHTML = "";
    currentChat = [];
    welcome.style.display = "block";
    input.value = "";
}

updateGreeting();
function openSettings() {
    document.getElementById("settingsPopup").style.display = "flex";
    document.getElementById("settingsName").value =
        localStorage.getItem("locaName") || "";
}

function closeSettings() {
    document.getElementById("settingsPopup").style.display = "none";
}

function saveSettings() {
    const name = document.getElementById("settingsName").value.trim();

    if (!name) return;

    localStorage.setItem("locaName", name);

    document.getElementById("profileName").textContent = name;
    document.getElementById("helloName").textContent = ", " + name;

    closeSettings();
}
function changeModel() {
    const model = document.getElementById("modelSelect").value;

    localStorage.setItem("locaModel", model);

    console.log("Selected model:", model);
}

window.addEventListener("DOMContentLoaded", () => {
    const savedModel = localStorage.getItem("locaModel");

    if (savedModel) {
        document.getElementById("modelSelect").value = savedModel;
    }
});