
// =====================================
// LOCA AI - COMPLETE MAIN JAVASCRIPT
// FIXED CHAT HISTORY + DROPDOWN + THINKING
// =====================================


// =====================================
// GLOBAL VARIABLES
// =====================================

let currentChat = [];
let currentChatId = null;
let currentChatTitle = "";
let pendingImage = null;

let username = localStorage.getItem("locaName") || "";
let currentUser = null;
let personalMemories = [];

let isSending = false;
let recognition = null;
let isListening = false;
let audioContext = null;

const API_URL = "http://127.0.0.1:8000/chat";

const messages = document.getElementById("messages");
const input = document.getElementById("messageInput");
const welcome = document.getElementById("welcome");
const history = document.getElementById("history");

const loginScreen = document.getElementById("loginScreen");
const appScreen = document.querySelector(".app");

const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");
const authMessage = document.getElementById("authMessage");

const showSignup = document.getElementById("showSignup");
const showLogin = document.getElementById("showLogin");


// =====================================
// DEVICE TIMEZONE
// =====================================

function getDeviceTimezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch (error) {
        console.error("TIMEZONE ERROR:", error);
        return "UTC";
    }
}


// =====================================
// AUTHENTICATION
// =====================================

function displayAuthMessage(message, success = false) {
    if (!authMessage) return;

    authMessage.textContent = message;
    authMessage.style.color = success ? "#7ee7a1" : "#ff8585";
}


function showLoginScreen() {
    if (loginScreen) loginScreen.style.display = "flex";
    if (appScreen) appScreen.style.display = "none";
}


function showAppScreen(user) {
    if (loginScreen) loginScreen.style.display = "none";
    if (appScreen) appScreen.style.display = "flex";

    currentUser = user;

    username =
        user.displayName ||
        user.email?.split("@")[0] ||
        "User";

    localStorage.setItem("locaName", username);

    updateGreeting();
}


// SWITCH TO SIGNUP

if (showSignup) {
    showSignup.addEventListener("click", function(event) {
        event.preventDefault();

        if (loginForm) loginForm.hidden = true;
        if (signupForm) signupForm.hidden = false;

        displayAuthMessage("");
    });
}


// SWITCH TO LOGIN

if (showLogin) {
    showLogin.addEventListener("click", function(event) {
        event.preventDefault();

        if (signupForm) signupForm.hidden = true;
        if (loginForm) loginForm.hidden = false;

        displayAuthMessage("");
    });
}


// SIGN UP

if (signupForm) {
    signupForm.addEventListener("submit", async function(event) {
        event.preventDefault();

        const name = document.getElementById("signupName").value.trim();
        const email = document.getElementById("signupEmail").value.trim();
        const password = document.getElementById("signupPassword").value;

        if (!name || !email || !password) {
            displayAuthMessage("Please complete all fields.");
            return;
        }

        const button = document.getElementById("signupButton");

        if (button) {
            button.disabled = true;
            button.textContent = "Creating account...";
        }

        try {
            const result = await auth.createUserWithEmailAndPassword(
                email,
                password
            );

            await result.user.updateProfile({
                displayName: name
            });

            username = name;
            localStorage.setItem("locaName", name);

            await result.user.reload();

            displayAuthMessage("Account created successfully!", true);

            showAppScreen(auth.currentUser);

            await loadPersonalMemories();
            await loadChats();

        } catch (error) {
            console.error("SIGNUP ERROR:", error);
            displayAuthMessage(error.message);

        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = "Create Account";
            }
        }
    });
}


// LOGIN

if (loginForm) {
    loginForm.addEventListener("submit", async function(event) {
        event.preventDefault();

        const email = document.getElementById("loginEmail").value.trim();
        const password = document.getElementById("loginPassword").value;

        const button = document.getElementById("loginButton");

        if (button) {
            button.disabled = true;
            button.textContent = "Signing in...";
        }

        try {
            await auth.signInWithEmailAndPassword(email, password);
            displayAuthMessage("Signed in successfully!", true);

        } catch (error) {
            console.error("LOGIN ERROR:", error);
            displayAuthMessage(error.message);

        } finally {
            if (button) {
                button.disabled = false;
                button.textContent = "Sign In";
            }
        }
    });
}


// AUTH STATE

auth.onAuthStateChanged(async function(user) {
    currentUser = user;

    if (user) {
        showAppScreen(user);

        try {
            await loadPersonalMemories();
            await loadChats();

        } catch (error) {
            console.error("ACCOUNT LOADING ERROR:", error);
        }

    } else {
        currentChat = [];
        currentChatId = null;
        currentChatTitle = "";
        personalMemories = [];
        pendingImage = null;

        if (history) history.innerHTML = "";
        if (messages) messages.innerHTML = "";

        showLoginScreen();
    }
});


// =====================================
// FIRESTORE CHAT STORAGE
// =====================================

function getChatsCollection() {
    if (!currentUser) {
        throw new Error("You must be signed in.");
    }

    return db
        .collection("users")
        .doc(currentUser.uid)
        .collection("chats");
}


// GENERATE CHAT TITLE

function generateChatTitle(text) {
    const cleaned = String(text || "")
        .replace(/\s+/g, " ")
        .trim();

    if (!cleaned) return "New chat";

    const words = cleaned.split(" ");

    let title = words.slice(0, 7).join(" ");

    if (words.length > 7) {
        title += "...";
    }

    return title;
}


// SAVE CURRENT CHAT

async function saveCurrentChat() {
    if (!currentUser || currentChat.length === 0) return;

    try {
        const firstUserMessage = currentChat.find(
            message => message.type === "user"
        );

        if (!currentChatTitle) {
            currentChatTitle = firstUserMessage
                ? generateChatTitle(firstUserMessage.text)
                : "New chat";
        }

        const chatData = {
            title: currentChatTitle,
            messages: currentChat,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };

        if (!currentChatId) {
            chatData.createdAt =
                firebase.firestore.FieldValue.serverTimestamp();

            chatData.isSaved = false;

            const newChat = await getChatsCollection().add(chatData);

            currentChatId = newChat.id;

        } else {
            await getChatsCollection()
                .doc(currentChatId)
                .set(chatData, { merge: true });
        }

        await loadChats();

    } catch (error) {
        console.error("CHAT SAVE ERROR:", error);
    }
}


// LOAD ALL CONVERSATIONS

async function loadChats() {
    if (!currentUser || !history) return;

    history.innerHTML = "";

    try {
        const snapshot = await getChatsCollection()
            .orderBy("updatedAt", "desc")
            .get();

        if (snapshot.empty) {
            const empty = document.createElement("p");

            empty.textContent = "No conversations yet.";
            empty.style.color = "#77727f";
            empty.style.fontSize = "12px";
            empty.style.padding = "10px";

            history.appendChild(empty);
            return;
        }

        snapshot.forEach(documentSnapshot => {
            const chat = documentSnapshot.data();

            createHistoryItem(
                documentSnapshot.id,
                chat.title || "New chat",
                chat.isSaved === true
            );
        });

    } catch (error) {
        console.error("FIRESTORE HISTORY ERROR:", error);

        const errorText = document.createElement("p");

        errorText.textContent = "Unable to load conversations.";
        errorText.style.color = "#ff8585";
        errorText.style.fontSize = "12px";

        history.appendChild(errorText);
    }
}


// =====================================
// CHAT HISTORY DROPDOWN
// =====================================

function createHistoryItem(chatId, title, isSaved = false) {
    const row = document.createElement("div");
    row.className = "history-item";

    const openButton = document.createElement("button");
    openButton.className = "history-chat-title";
    openButton.type = "button";
    openButton.textContent = title;
    openButton.title = title;

    if (chatId === currentChatId) {
        openButton.style.background = "rgba(168,85,247,0.16)";
        openButton.style.color = "white";
    }

    openButton.addEventListener("click", function() {
        openChat(chatId);
    });

    const menuButton = document.createElement("button");
    menuButton.className = "history-menu-button";
    menuButton.type = "button";
    menuButton.textContent = "⋯";
    menuButton.title = "Conversation options";

    const dropdown = document.createElement("div");
    dropdown.className = "history-dropdown";

    const renameButton = document.createElement("button");
    renameButton.type = "button";
    renameButton.textContent = "✏️  Rename";

    renameButton.addEventListener("click", function(event) {
        event.stopPropagation();
        dropdown.classList.remove("open");
        renameChat(chatId, title);
    });

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.textContent = isSaved
        ? "★  Remove from saved"
        : "☆  Save conversation";

    saveButton.addEventListener("click", async function(event) {
        event.stopPropagation();
        dropdown.classList.remove("open");
        await toggleSavedChat(chatId, isSaved);
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-chat-option";
    deleteButton.textContent = "🗑️  Delete";

    deleteButton.addEventListener("click", function(event) {
        event.stopPropagation();
        dropdown.classList.remove("open");
        deleteChat(chatId);
    });

    dropdown.appendChild(renameButton);
    dropdown.appendChild(saveButton);
    dropdown.appendChild(deleteButton);

    menuButton.addEventListener("click", function(event) {
        event.stopPropagation();

        const wasOpen = dropdown.classList.contains("open");

        document.querySelectorAll(".history-dropdown.open").forEach(menu => {
            menu.classList.remove("open");
        });

        if (!wasOpen) {
            dropdown.classList.add("open");
        }
    });

    dropdown.addEventListener("click", function(event) {
        event.stopPropagation();
    });

    row.appendChild(openButton);
    row.appendChild(menuButton);
    row.appendChild(dropdown);

    history.appendChild(row);
}


// CLOSE DROPDOWNS WHEN CLICKING ELSEWHERE

document.addEventListener("click", function() {
    document.querySelectorAll(".history-dropdown.open").forEach(menu => {
        menu.classList.remove("open");
    });
});


// SAVE OR UNSAVE A CONVERSATION

async function toggleSavedChat(chatId, currentlySaved) {
    if (!currentUser) return;

    try {
        await getChatsCollection()
            .doc(chatId)
            .update({
                isSaved: !currentlySaved
            });

        await loadChats();

    } catch (error) {
        console.error("SAVE CHAT ERROR:", error);
        alert("Unable to update saved conversation.");
    }
}


// OPEN EXISTING CONVERSATION

async function openChat(chatId) {
    if (!currentUser || isSending) return;

    if (chatId === currentChatId) return;

    if (currentChat.length > 0) {
        await saveCurrentChat();
    }

    try {
        const documentSnapshot = await getChatsCollection()
            .doc(chatId)
            .get();

        if (!documentSnapshot.exists) {
            alert("This conversation could not be found.");
            await loadChats();
            return;
        }

        const data = documentSnapshot.data();

        currentChatId = chatId;
        currentChatTitle = data.title || "New chat";

        currentChat = Array.isArray(data.messages)
            ? data.messages
            : [];

        pendingImage = null;

        renderConversation();

        await loadChats();

    } catch (error) {
        console.error("OPEN CHAT ERROR:", error);
        alert("Unable to open this conversation.");
    }
}


// RENAME CONVERSATION

async function renameChat(chatId, oldTitle) {
    if (!currentUser) return;

    const newTitle = prompt("Enter a new chat title:", oldTitle);

    if (newTitle === null) return;

    const cleanedTitle = newTitle.trim();

    if (!cleanedTitle) {
        alert("The title cannot be empty.");
        return;
    }

    try {
        await getChatsCollection()
            .doc(chatId)
            .update({
                title: cleanedTitle,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

        if (currentChatId === chatId) {
            currentChatTitle = cleanedTitle;
        }

        await loadChats();

    } catch (error) {
        console.error("RENAME ERROR:", error);
        alert("Unable to rename this conversation.");
    }
}


// DELETE CONVERSATION

async function deleteChat(chatId) {
    if (!currentUser) return;

    const confirmed = confirm(
        "Are you sure you want to delete this conversation?"
    );

    if (!confirmed) return;

    try {
        await getChatsCollection()
            .doc(chatId)
            .delete();

        if (currentChatId === chatId) {
            currentChat = [];
            currentChatId = null;
            currentChatTitle = "";
            pendingImage = null;

            if (messages) messages.innerHTML = "";
            if (welcome) welcome.style.display = "";
        }

        await loadChats();

    } catch (error) {
        console.error("DELETE ERROR:", error);
        alert("Unable to delete this conversation.");
    }
}


// COMPATIBILITY WITH OLD HISTORY FUNCTION

async function updateHistory() {
    await saveCurrentChat();
}


// =====================================
// PERSONAL MEMORY SYSTEM
// =====================================

function getMemoriesCollection() {
    if (!currentUser) {
        throw new Error("You must be signed in.");
    }

    return db
        .collection("users")
        .doc(currentUser.uid)
        .collection("memories");
}


// LOAD PERSONAL MEMORIES

async function loadPersonalMemories() {
    if (!currentUser) return;

    try {
        const snapshot = await getMemoriesCollection().get();

        personalMemories = snapshot.docs
            .map(doc => doc.data().text)
            .filter(memory =>
                typeof memory === "string" && memory.trim()
            );

        console.log("PERSONAL MEMORIES LOADED:", personalMemories);

    } catch (error) {
        console.error("MEMORY LOADING ERROR:", error);
        personalMemories = [];
    }
}


// SAVE PERSONAL MEMORY

async function savePersonalMemory(memory) {
    if (!currentUser || !memory) return;

    const cleaned = memory.trim();

    if (!cleaned || cleaned.length > 500) return;

    const alreadyExists = personalMemories.some(
        item => item.toLowerCase() === cleaned.toLowerCase()
    );

    if (alreadyExists) return;

    try {
        await getMemoriesCollection().add({
            text: cleaned,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });

        personalMemories.push(cleaned);

        console.log("PERSONAL MEMORY SAVED:", cleaned);

    } catch (error) {
        console.error("MEMORY SAVE ERROR:", error);
    }
}


// DETECT PERSONAL INFORMATION

async function rememberFromMessage(message) {
    const text = message.trim();

    if (!text) return;

    const rememberMatch = text.match(
        /^(?:please\s+)?remember(?:\s+that)?\s+(.+)$/i
    );

    if (rememberMatch) {
        await savePersonalMemory(rememberMatch[1]);
        return;
    }

    const preferencePatterns = [
        /^my favourite .+$/i,
        /^my favorite .+$/i,
        /^i prefer .+$/i,
        /^i love .+$/i,
        /^i like .+$/i,
        /^i play .+$/i
    ];

    if (preferencePatterns.some(pattern => pattern.test(text))) {
        await savePersonalMemory(text);
    }
}


// =====================================
// AUDIO EFFECT
// =====================================

function playAura() {
    try {
        const AudioContextClass =
            window.AudioContext || window.webkitAudioContext;

        if (!AudioContextClass) return;

        if (!audioContext) {
            audioContext = new AudioContextClass();
        }

        if (audioContext.state === "suspended") {
            audioContext.resume();
        }

        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();

        oscillator.type = "sine";

        oscillator.frequency.setValueAtTime(
            520,
            audioContext.currentTime
        );

        oscillator.frequency.exponentialRampToValueAtTime(
            780,
            audioContext.currentTime + 0.12
        );

        gain.gain.setValueAtTime(
            0.045,
            audioContext.currentTime
        );

        gain.gain.exponentialRampToValueAtTime(
            0.001,
            audioContext.currentTime + 0.18
        );

        oscillator.connect(gain);
        gain.connect(audioContext.destination);

        oscillator.start();
        oscillator.stop(audioContext.currentTime + 0.18);

    } catch (error) {
        console.log("AUDIO ERROR:", error);
    }
}


// =====================================
// GREETING
// =====================================

function updateGreeting() {
    const helloName = document.getElementById("helloName");
    const profileName = document.getElementById("profileName");

    if (helloName) {
        helloName.textContent = username ? " " + username : "";
    }

    if (profileName) {
        profileName.textContent = username || "Your account";
    }

    const avatar = document.querySelector(".avatar");

    if (avatar) {
        avatar.textContent = username
            ? username.charAt(0).toUpperCase()
            : "L";
    }
}


// =====================================
// SETTINGS
// =====================================

function openSettings() {
    const popup = document.getElementById("settingsPopup");
    const settingsName = document.getElementById("settingsName");

    if (popup) popup.style.display = "flex";

    if (settingsName) {
        settingsName.value = username;
    }
}


function closeSettings() {
    const popup = document.getElementById("settingsPopup");

    if (popup) popup.style.display = "none";
}


async function saveSettings() {
    const settingsName = document.getElementById("settingsName");

    if (!settingsName) return;

    const newName = settingsName.value.trim();

    if (!newName) {
        alert("Please enter your name.");
        return;
    }

    try {
        if (auth.currentUser) {
            await auth.currentUser.updateProfile({
                displayName: newName
            });
        }

        username = newName;
        localStorage.setItem("locaName", newName);

        updateGreeting();
        closeSettings();

    } catch (error) {
        console.error("SETTINGS ERROR:", error);
        alert("Unable to save your settings.");
    }
}


// =====================================
// MARKDOWN
// =====================================

function escapeHTML(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


function formatInline(text) {
    let result = escapeHTML(text);

    result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
    result = result.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    result = result.replace(/__(.*?)__/g, "<strong>$1</strong>");
    result = result.replace(/\*(.*?)\*/g, "<em>$1</em>");
    result = result.replace(/_(.*?)_/g, "<em>$1</em>");
    result = result.replace(/~~(.*?)~~/g, "<del>$1</del>");

    return result;
}


function renderMarkdown(text) {
    if (!text) return "";

    const lines = String(text).split("\n");

    let html = "";
    let inList = false;
    let listType = "";
    let inCode = false;
    let codeContent = [];

    function closeList() {
        if (inList) {
            html += listType === "ol" ? "</ol>" : "</ul>";
            inList = false;
            listType = "";
        }
    }

    function closeCode() {
        html += "<pre><code>" +
            escapeHTML(codeContent.join("\n")) +
            "</code></pre>";

        codeContent = [];
        inCode = false;
    }

    for (const line of lines) {
        const trimmed = line.trim();

        if (trimmed.startsWith("```")) {
            if (inCode) {
                closeCode();
            } else {
                closeList();
                inCode = true;
            }

            continue;
        }

        if (inCode) {
            codeContent.push(line);
            continue;
        }

        if (!trimmed) {
            closeList();
            continue;
        }

        if (/^#{1,4}\s/.test(trimmed)) {
            closeList();

            const level = trimmed.match(/^#+/)[0].length;
            const content = trimmed.replace(/^#{1,4}\s/, "");

            html += `<h${level}>${formatInline(content)}</h${level}>`;
            continue;
        }

        if (/^---+$/.test(trimmed)) {
            closeList();
            html += "<hr>";
            continue;
        }

        if (trimmed.startsWith(">")) {
            closeList();

            html += `<blockquote>${formatInline(
                trimmed.replace(/^>\s?/, "")
            )}</blockquote>`;

            continue;
        }

        if (/^[-*]\s/.test(trimmed)) {
            if (!inList || listType !== "ul") {
                closeList();
                html += "<ul>";
                inList = true;
                listType = "ul";
            }

            html += `<li>${formatInline(
                trimmed.replace(/^[-*]\s/, "")
            )}</li>`;

            continue;
        }

        if (/^\d+\.\s/.test(trimmed)) {
            if (!inList || listType !== "ol") {
                closeList();
                html += "<ol>";
                inList = true;
                listType = "ol";
            }

            html += `<li>${formatInline(
                trimmed.replace(/^\d+\.\s/, "")
            )}</li>`;

            continue;
        }

        closeList();

        html += `<p>${formatInline(trimmed)}</p>`;
    }

    if (inCode) closeCode();

    closeList();

    return html;
}


// =====================================
// MESSAGE DISPLAY
// =====================================

function scrollToBottom() {
    const chatArea = document.getElementById("chatArea");

    if (chatArea) {
        chatArea.scrollTop = chatArea.scrollHeight;
    }
}


function addMessage(text, type) {
    const div = document.createElement("div");

    div.className = "message " +
        (type === "user" ? "user-message" : "bot-message");

    if (type === "user") {
        div.textContent = text;
    } else {
        div.innerHTML = renderMarkdown(text);
    }

    messages.appendChild(div);

    currentChat.push({
        text: text,
        type: type
    });

    scrollToBottom();

    return div;
}


// RENDER LOADED CONVERSATION

function renderConversation() {
    if (!messages) return;

    messages.innerHTML = "";

    if (!currentChat.length) {
        if (welcome) welcome.style.display = "";
        return;
    }

    if (welcome) welcome.style.display = "none";

    currentChat.forEach(message => {
        const div = document.createElement("div");

        div.className = "message " +
            (message.type === "user" ? "user-message" : "bot-message");

        if (message.type === "user") {
            div.textContent = message.text;
        } else {
            div.innerHTML = renderMarkdown(message.text);
        }

        messages.appendChild(div);
    });

    scrollToBottom();
}


// =====================================
// THINKING ANIMATION
// =====================================

function createThinkingMessage() {
    const thinking = document.createElement("div");

    thinking.className = "message thinking-message active";

    const pulse = document.createElement("span");
    pulse.className = "thinking-pulse";

    thinking.appendChild(pulse);
    messages.appendChild(thinking);

    scrollToBottom();

    return thinking;
}


// =====================================
// SEND MESSAGE
// =====================================

async function sendMessage(text) {
    if (isSending) return;

    if (!currentUser) {
        alert("Please sign in first.");
        return;
    }

    text = String(text || "").trim();

    if (!text && !pendingImage) return;

    isSending = true;

    const sendButton = document.querySelector(".send");

    if (sendButton) sendButton.disabled = true;

    playAura();

    if (welcome) welcome.style.display = "none";

    const imageBeingSent = pendingImage;
    const messageText = text || "Please analyse this image.";

    // Add the user's message
    addMessage(messageText, "user");

    if (input) input.value = "";

    // Show purple thinking circle while waiting
    const thinking = createThinkingMessage();

    try {
        await rememberFromMessage(messageText);

        // Save the user's message
        await saveCurrentChat();

        const conversationHistory = currentChat
            .slice(0, -1)
            .filter(item =>
                item.type === "user" || item.type === "bot"
            )
            .map(item => ({
                role: item.type === "bot" ? "assistant" : "user",
                content: item.text
            }));

        const modelSelect = document.getElementById("modelSelect");

        const selectedModel = modelSelect
            ? modelSelect.value
            : "LOCA Smart";

        const deviceTimezone = getDeviceTimezone();

        console.log("DEVICE TIMEZONE:", deviceTimezone);

        const response = await fetch(API_URL, {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                message: messageText,
                model: selectedModel,
                history: conversationHistory,
                memories: personalMemories,
                image: imageBeingSent,
                timezone: deviceTimezone,
                locale: navigator.language || "en-GB"
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Something went wrong.");
        }

        const reply = data.reply || data.response;

        if (!reply) {
            throw new Error("LOCA returned an empty response.");
        }

        // Remove the thinking circle
        thinking.remove();

        // Display the complete, formatted answer
        // No raw Markdown symbols are shown during generation.
        addMessage(reply, "bot");

        pendingImage = null;

        await saveCurrentChat();

    } catch (error) {
        console.error("LOCA ERROR:", error);

        thinking.remove();

        const errorMessage =
            "Sorry, something went wrong. " + error.message;

        addMessage(errorMessage, "bot");

        await saveCurrentChat();

    } finally {
        isSending = false;

        if (sendButton) sendButton.disabled = false;

        scrollToBottom();
    }
}


// =====================================
// CHAT FORM
// =====================================

const chatForm = document.getElementById("chatForm");

if (chatForm) {
    chatForm.addEventListener("submit", function(event) {
        event.preventDefault();

        if (input) sendMessage(input.value);
    });
}


// =====================================
// NEW CHAT
// =====================================

async function newChat() {
    if (isSending) return;

    await saveCurrentChat();

    currentChat = [];
    currentChatId = null;
    currentChatTitle = "";
    pendingImage = null;

    if (messages) messages.innerHTML = "";

    if (welcome) welcome.style.display = "";

    const featurePanel = document.getElementById("featurePanel");

    if (featurePanel) {
        featurePanel.style.display = "none";
    }

    if (messages) messages.style.display = "";
    if (input) input.value = "";

    await loadChats();
}


// =====================================
// SUGGESTIONS
// =====================================

function suggest(text) {
    if (input) {
        input.value = text;
        sendMessage(text);
    }
}


// =====================================
// WORKSPACE TABS
// =====================================

function showFeature(feature) {
    const panel = document.getElementById("featurePanel");
    const featureTitle = document.getElementById("featureTitle");
    const featureDescription = document.getElementById("featureDescription");

    if (!panel) return;

    if (welcome) welcome.style.display = "none";
    if (messages) messages.style.display = "none";

    panel.style.display = "block";

    if (featureTitle) featureTitle.textContent = feature;

    if (featureDescription) {
        featureDescription.textContent =
            feature + " is part of your LOCA AI workspace.";
    }
}


function backToChat() {
    const panel = document.getElementById("featurePanel");

    if (panel) panel.style.display = "none";

    if (messages) messages.style.display = "";

    if (welcome) {
        welcome.style.display =
            currentChat.length === 0 ? "" : "none";
    }
}


// =====================================
// MODEL SELECTOR
// =====================================

function changeModel() {
    const modelSelect = document.getElementById("modelSelect");

    if (!modelSelect) return;

    localStorage.setItem("locaModel", modelSelect.value);
}


const savedModel = localStorage.getItem("locaModel");
const modelSelect = document.getElementById("modelSelect");

if (savedModel && modelSelect) {
    modelSelect.value = savedModel;
}


// =====================================
// UPLOAD MENU
// =====================================

function toggleUploadMenu() {
    const menu = document.getElementById("uploadMenu");
    const button = document.querySelector(".attach");

    if (!menu) return;

    const isVisible = menu.style.display === "block";

    menu.style.display = isVisible ? "none" : "block";

    if (button) {
        button.classList.toggle("rotated", !isVisible);
    }
}


function uploadImage() {
    toggleUploadMenu();

    const imageInput = document.getElementById("imageInput");

    if (imageInput) imageInput.click();
}


function uploadDocument() {
    toggleUploadMenu();

    const documentInput = document.getElementById("documentInput");

    if (documentInput) documentInput.click();
}


// =====================================
// FILE UPLOADS
// =====================================

function displayUploadedFiles(files) {
    if (!files || files.length === 0) return;

    Array.from(files).forEach(file => {
        if (file.type.startsWith("image/")) {
            if (file.size > 8 * 1024 * 1024) {
                alert("Images must be smaller than 8 MB.");
                return;
            }

            const reader = new FileReader();

            reader.onload = function(event) {
                pendingImage = event.target.result;

                const preview = document.createElement("div");

                preview.className = "message user-message";
                preview.textContent = "📷 Image attached: " + file.name;

                if (messages) messages.appendChild(preview);

                currentChat.push({
                    text: "Uploaded image: " + file.name,
                    type: "user"
                });

                if (welcome) welcome.style.display = "none";

                saveCurrentChat();
                scrollToBottom();
            };

            reader.onerror = function() {
                alert("Unable to read this image.");
            };

            reader.readAsDataURL(file);

        } else {
            const preview = document.createElement("div");

            preview.className = "message user-message";
            preview.textContent = "📄 Document attached: " + file.name;

            if (messages) messages.appendChild(preview);

            currentChat.push({
                text: "Uploaded document: " + file.name,
                type: "user"
            });

            if (welcome) welcome.style.display = "none";

            saveCurrentChat();
            scrollToBottom();

            alert(
                "The document has been added to the chat display. " +
                "Your current Python backend does not yet read document contents."
            );
        }
    });
}


const imageInput = document.getElementById("imageInput");

if (imageInput) {
    imageInput.addEventListener("change", function() {
        displayUploadedFiles(this.files);
        this.value = "";
    });
}


const documentInput = document.getElementById("documentInput");

if (documentInput) {
    documentInput.addEventListener("change", function() {
        displayUploadedFiles(this.files);
        this.value = "";
    });
}


// =====================================
// VOICE MODE
// =====================================

function closeVoiceMode() {
    const overlay = document.getElementById("voiceOverlay");

    if (overlay) overlay.style.display = "none";

    if (recognition && isListening) {
        recognition.stop();
    }
}


function toggleDictation() {
    const overlay = document.getElementById("voiceOverlay");
    const status = document.getElementById("voiceStatus");
    const transcript = document.getElementById("voiceTranscript");
    const micButton = document.getElementById("micButton");

    const SpeechRecognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        alert("Voice recognition is not supported in this browser.");
        return;
    }

    if (isListening && recognition) {
        recognition.stop();
        return;
    }

    if (overlay) overlay.style.display = "flex";

    if (!recognition) {
        recognition = new SpeechRecognition();

        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = navigator.language || "en-GB";

        recognition.onstart = function() {
            isListening = true;

            if (status) status.textContent = "Listening...";
            if (micButton) micButton.classList.add("listening");
        };

        recognition.onresult = function(event) {
            let finalTranscript = "";
            let interimTranscript = "";

            for (
                let i = event.resultIndex;
                i < event.results.length;
                i++
            ) {
                const transcriptText =
                    event.results[i][0].transcript;

                if (event.results[i].isFinal) {
                    finalTranscript += transcriptText;
                } else {
                    interimTranscript += transcriptText;
                }
            }

            if (transcript) {
                transcript.textContent =
                    finalTranscript || interimTranscript;
            }

            if (finalTranscript.trim() && input) {
                input.value = finalTranscript.trim();
            }
        };

        recognition.onerror = function(event) {
            console.error("VOICE ERROR:", event.error);

            if (status) {
                status.textContent =
                    "Voice recognition error: " + event.error;
            }
        };

        recognition.onend = function() {
            isListening = false;

            if (micButton) {
                micButton.classList.remove("listening");
            }

            if (status) {
                status.textContent = input && input.value.trim()
                    ? "Voice input ready. Press send when you're ready."
                    : "Speak naturally. I'm listening.";
            }
        };
    }

    try {
        recognition.start();
    } catch (error) {
        console.error("VOICE START ERROR:", error);
    }
}


// VOICE SUGGESTION

window.voiceSuggestion = function(text) {
    if (input) {
        input.value = text;
    }

    closeVoiceMode();
    sendMessage(text);
};


// =====================================
// STARTUP
// =====================================

updateGreeting();

console.log("LOCA AI JavaScript loaded successfully.");
