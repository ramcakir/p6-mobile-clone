const app = {
     {
        activities: [],
        settings: {
            startDate: new Date().toISOString().split('T')[0],
            workStart: '08:00'
        }
    },

    init() {
        this.loadSettings();
        this.render();
    },

    // --- Data Management ---

    loadSettings() {
        const stored = localStorage.getItem('p6_settings');
        if (stored) this.data.settings = JSON.parse(stored);
        document.getElementById('setting-start-date').value = this.data.settings.startDate;
        document.getElementById('setting-work-start').value = this.data.settings.workStart;
    },

    saveSettings() {
        this.data.settings.startDate = document.getElementById('setting-start-date').value;
        this.data.settings.workStart = document.getElementById('setting-work-start').value;
        localStorage.setItem('p6_settings', JSON.stringify(this.data.settings));
        this.toggleSettings();
        this.render(); // Recalculate schedule
        this.showToast('Settings Saved');
    },

    loadTemplate() {
        if(!confirm("This will overwrite current data. Continue?")) return;
        
        const template = [
            { id: 1, name: "Project Start", duration: 0, type: "Milestone", category: "Early Design", predecessors: [] },
            { id: 2, name: "Concept Design", duration: 10, type: "Task", category: "Early Design", predecessors: [{id: 1, type: "FS"}] },
            { id: 3, name: "FEED", duration: 20, type: "Task", category: "Engineering", predecessors: [{id: 2, type: "FS"}] },
            { id: 4, name: "Detailed Eng", duration: 30, type: "Task", category: "Engineering", predecessors: [{id: 3, type: "FS"}] },
            { id: 5, name: "Long Lead Procurement", duration: 40, type: "Task", category: "Procurement", predecessors: [{id: 3, type: "SS"}] },
            { id: 6, name: "Bulk Procurement", duration: 20, type: "Task", category: "Procurement", predecessors: [{id: 4, type: "FS"}] },
            { id: 7, name: "Site Prep", duration: 15, type: "Task", category: "Construction", predecessors: [{id: 4, type: "FS"}] },
            { id: 8, name: "Civil Works", duration: 45, type: "Task", category: "Construction", predecessors: [{id: 7, type: "FS"}, {id: 5, type: "FS"}] },
            { id: 9, name: "Mechanical Install", duration: 30, type: "Task", category: "Construction", predecessors: [{id: 8, type: "FS"}] },
            { id: 10, name: "Commissioning", duration: 10, type: "Task", category: "Commissioning", predecessors: [{id: 9, type: "FS"}] },
            { id: 11, name: "Handover", duration: 0, type: "Milestone", category: "Start up", predecessors: [{id: 10, type: "FS"}] }
        ];
        this.data.activities = template;
        this.render();
        this.showToast('EPC Template Loaded');
    },

    exportProject() {
        const dataStr = "text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(this.data));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", "project_schedule.json");
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    },

    importProject(input) {
        const file = input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const json = JSON.parse(e.target.result);
                if(json.activities) {
                    this.data.activities = json.activities;
                    this.render();
                    this.showToast('Project Imported');
                }
            } catch (err) {
                alert('Invalid JSON file');
            }
        };
        reader.readAsText(file);
    },

    // --- CPM Engine ---

    calculateSchedule() {
        // 1. Check for Cycles
        if (this.hasCycle()) {
            this.showToast("Error: Circular Dependency Detected!");
            return false;
        }

        const activities = JSON.parse(JSON.stringify(this.data.activities)); // Deep copy
        const startObj = new Date(this.data.settings.startDate);
        // Normalize start to midnight
        startObj.setHours(0,0,0,0); 

        // Initialize
        activities.forEach(act => {
            act.ES = null; // Early Start
            act.EF = null; // Early Finish
            act.predecessors = act.predecessors || [];
        });

        // Forward Pass (Iterative approach for simplicity)
        let changed = true;
        let iterations = 0;
        const maxIterations = activities.length * 2; // Safety break

        while (changed && iterations < maxIterations) {
            changed = false;
            iterations++;

            activities.forEach(act => {
                let maxPreDate = startObj.getTime(); // Default to project start

                if (act.predecessors && act.predecessors.length > 0) {
                    act.predecessors.forEach(pred => {
                        const predAct = activities.find(a => a.id == pred.id);
                        if (predAct) {
                            if (predAct.ES === null) return; // Predecessor not calculated yet

                            let preDate;
                            if (pred.type === 'FS') {
                                preDate = predAct.EF;
                            } else if (pred.type === 'SS') {
                                preDate = predAct.ES;
                            }

                            if (preDate > maxPreDate) maxPreDate = preDate;
                        }
                    });
                }

                // Calculate ES/EF
                const newES = maxPreDate;
                const durationMs = act.duration * 24 * 60 * 60 * 1000;
                const newEF = newES + durationMs;

                if (act.ES === null || act.ES !== newES) {
                    act.ES = newES;
                    act.EF = newEF;
                    changed = true;
                }
            });
        }

        this.data.activities = activities;
        return true;
    },

    hasCycle() {
        // Simple DFS for cycle detection
        const adj = {};
        this.data.activities.forEach(a => {
            adj[a.id] = (a.predecessors || []).map(p => p.id);
        });

        const visited = new Set();
        const recStack = new Set();

        const dfs = (nodeId) => {
            visited.add(nodeId);
            recStack.add(nodeId);

            if (adj[nodeId]) {
                for (let neighbor of adj[nodeId]) {
                    if (!visited.has(neighbor)) {
                        if (dfs(neighbor)) return true;
                    } else if (recStack.has(neighbor)) {
                        return true;
                    }
                }
            }
            recStack.delete(nodeId);
            return false;
        };

        for (let act of this.data.activities) {
            if (!visited.has(act.id)) {
                if (dfs(act.id)) return true;
            }
        }
        return false;
    },

    // --- UI Rendering ---

    render() {
        const success = this.calculateSchedule();
        if (!success) return;

        this.renderList();
        this.renderGantt();
    },

    renderList() {
        const tbody = document.getElementById('activity-list-body');
        tbody.innerHTML = '';
        
        this.data.activities.forEach(act => {
            const tr = document.createElement('tr');
            tr.className = "border-b hover:bg-gray-50";
            
            const formatDate = (ms) => ms ? new Date(ms).toLocaleDateString() : '-';

            tr.innerHTML = `
                <td class="p-3 font-bold text-gray-600">${act.id}</td>
                <td class="p-3">
                    <div class="font-medium">${act.name}</div>
                    <div class="text-xs text-gray-500">${act.category}</div>
                </td>
                <td class="p-3">${act.duration}</td>
                <td class="p-3 text-sm">${formatDate(act.ES)}</td>
                <td class="p-3 text-sm">${formatDate(act.EF)}</td>
                <td class="p-3 text-right">
                    <button onclick="app.openModal(${act.id})" class="text-blue-600 hover:underline text-xs">Edit</button>
                    <button onclick="app.deleteActivity(${act.id})" class="text-red-600 hover:underline text-xs ml-2">Del</button>
                </td>
            `;
            tbody.appendChild(tr);
        });
    },

    renderGantt() {
        const container = document.getElementById('gantt-container');
        container.innerHTML = ''; // Clear

        if (this.data.activities.length === 0) {
            container.innerHTML = '<div class="text-center text-gray-400 mt-10">No activities to display</div>';
            return;
        }

        // Determine Timeline Range
        let minDate = Infinity;
        let maxDate = 0;
        this.data.activities.forEach(a => {
            if (a.ES < minDate) minDate = a.ES;
            if (a.EF > maxDate) maxDate = a.EF;
        });

        // Add padding (5 days)
        minDate -= (5 * 24 * 60 * 60 * 1000);
        maxDate += (5 * 24 * 60 * 60 * 1000);
        const totalDuration = maxDate - minDate;
        const dayWidth = 30; // Pixels per day
        const rowHeight = 40;
        
        const width = (totalDuration / (24 * 60 * 60 * 1000)) * dayWidth;
        const height = this.data.activities.length * rowHeight + 50;

        // Create SVG
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("width", "100%");
        svg.setAttribute("height", height);
        svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
        svg.classList.add("overflow-visible");

        // Grid Lines (Days)
        const days = totalDuration / (24 * 60 * 60 * 1000);
        for (let i = 0; i <= days; i++) {
            const x = i * dayWidth;
            const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
            line.setAttribute("x1", x);
            line.setAttribute("y1", 30);
            line.setAttribute("x2", x);
            line.setAttribute("y2", height);
            line.setAttribute("class", "grid-line");
            svg.appendChild(line);
            
            // Date Label
            if (i % 5 === 0) { // Show label every 5 days
                const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
                text.setAttribute("x", x + 2);
                text.setAttribute("y", 20);
                text.setAttribute("class", "text-xs fill-gray-500");
                const d = new Date(minDate + (i * 24 * 60 * 60 * 1000));
                text.textContent = `${d.getDate()}/${d.getMonth()+1}`;
                svg.appendChild(text);
            }
        }

        // Bars
        this.data.activities.forEach((act, index) => {
            const y = 40 + (index * rowHeight);
            const xStart = ((act.ES - minDate) / (24 * 60 * 60 * 1000)) * dayWidth;
            const xWidth = ((act.EF - act.ES) / (24 * 60 * 60 * 1000)) * dayWidth;
            
            // Color based on category
            let color = '#3b82f6'; // Default blue
            if(act.category === 'Engineering') color = '#8b5cf6';
            if(act.category === 'Procurement') color = '#f59e0b';
            if(act.category === 'Construction') color = '#ef4444';
            if(act.type === 'Milestone') color = '#10b981';

            // Bar
            const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
            rect.setAttribute("x", xStart);
            rect.setAttribute("y", y + 10);
            rect.setAttribute("width", Math.max(xWidth, 4)); // Min width for milestones
            rect.setAttribute("height", 15);
            rect.setAttribute("fill", color);
            rect.setAttribute("rx", 2);
            rect.setAttribute("class", "bar cursor-pointer");
            
            // Tooltip logic (simple title attribute for now)
            const startDate = new Date(act.ES).toLocaleDateString();
            const endDate = new Date(act.EF).toLocaleDateString();
            rect.setAttribute("title", `${act.name}\n${startDate} - ${endDate}`);

            svg.appendChild(rect);

            // Label
            const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
            text.setAttribute("x", xStart + 5);
            text.setAttribute("y", y + 22);
            text.setAttribute("class", "text-xs fill-gray-700 font-medium pointer-events-none");
            text.textContent = `${act.id}. ${act.name}`;
            svg.appendChild(text);
        });

        container.appendChild(svg);
    },

    // --- Modal & Form Logic ---

    openModal(id = null) {
        const modal = document.getElementById('activity-modal');
        const title = document.getElementById('modal-title');
        const form = document.getElementById('activity-form');
        
        modal.classList.remove('opacity-0', 'pointer-events-none');
        document.body.classList.add('modal-active');
        form.reset();

        if (id) {
            const act = this.data.activities.find(a => a.id === id);
            title.textContent = "Edit Activity";
            document.getElementById('edit-id').value = act.id;
            document.getElementById('edit-name').value = act.name;
            document.getElementById('edit-category').value = act.category;
            document.getElementById('edit-type').value = act.type;
            document.getElementById('edit-duration').value = act.duration;
            
            // Format predecessors for input
            const predString = act.predecessors.map(p => `${p.id}:${p.type}`).join(',');
            document.getElementById('edit-predecessors').value = predString;
        } else {
            title.textContent = "New Activity";
            document.getElementById('edit-id').value = '';
            // Auto ID
            const maxId = this.data.activities.reduce((max, a) => a.id > max ? a.id : max, 0);
            document.getElementById('edit-id').value = maxId + 1; 
        }
    },

    closeModal() {
        const modal = document.getElementById('activity-modal');
        modal.classList.add('opacity-0', 'pointer-events-none');
        document.body.classList.remove('modal-active');
    },

    saveActivity(e) {
        e.preventDefault();
        const id = parseInt(document.getElementById('edit-id').value);
        const name = document.getElementById('edit-name').value;
        const category = document.getElementById('edit-category').value;
        const type = document.getElementById('edit-type').value;
        const duration = parseInt(document.getElementById('edit-duration').value);
        const predRaw = document.getElementById('edit-predecessors').value;

        // Parse Predecessors
        const predecessors = [];
        if (predRaw.trim() !== '') {
            predRaw.split(',').forEach(p => {
                const parts = p.trim().split(':');
                if (parts.length === 2) {
                    predecessors.push({ id: parseInt(parts[0]), type: parts[1] });
                }
            });
        }

        const newAct = { id, name, duration, type, category, predecessors };

        const existingIndex = this.data.activities.findIndex(a => a.id === id);
        if (existingIndex >= 0) {
            this.data.activities[existingIndex] = newAct;
        } else {
            this.data.activities.push(newAct);
        }

        this.closeModal();
        this.render();
        this.showToast('Activity Saved');
    },

    deleteActivity(id) {
        if(confirm('Delete this activity?')) {
            this.data.activities = this.data.activities.filter(a => a.id !== id);
            this.render();
        }
    },

    checkLogic() {
        if(this.hasCycle()) {
            alert("CRITICAL ERROR: Circular dependency detected in logic.");
        } else {
            alert("Logic Check Passed: No circular dependencies found.");
        }
    },

    switchView(viewName) {
        document.getElementById('view-gantt').classList.add('hidden');
        document.getElementById('view-list').classList.add('hidden');
        document.getElementById('tab-gantt').classList.remove('text-blue-600', 'border-b-2', 'border-blue-600');
        document.getElementById('tab-list').classList.remove('text-blue-600', 'border-b-2', 'border-blue-600');

        document.getElementById(`view-${viewName}`).classList.remove('hidden');
        document.getElementById(`tab-${viewName}`).classList.add('text-blue-600', 'border-b-2', 'border-blue-600');
    },

    toggleSettings() {
        const modal = document.getElementById('settings-modal');
        const isHidden = modal.classList.contains('opacity-0');
        if(isHidden) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
        }
    },

    showToast(msg) {
        const toast = document.getElementById('toast');
        toast.textContent = msg;
        toast.classList.remove('opacity-0');
        setTimeout(() => {
            toast.classList.add('opacity-0');
        }, 3000);
    }
};

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    app.init();
});