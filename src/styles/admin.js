(function () {
    const storageKey = 'food-delivery-admin';
    const authShell = document.getElementById('adminAuthShell');
    const dashboard = document.getElementById('adminDashboard');
    const loginForm = document.getElementById('adminLoginForm');
    const loginStatus = document.getElementById('adminLoginStatus');
    const menuItemForm = document.getElementById('menuItemForm');
    const menuTableBody = document.getElementById('menuTableBody');
    const categorySelect = document.getElementById('categoryId');
    const formStatus = document.getElementById('formStatus');
    const restaurantForm = document.getElementById('restaurantForm');
    const restaurantFormStatus = document.getElementById('restaurantFormStatus');
    const categoryForm = document.getElementById('categoryForm');
    const categoryFormStatus = document.getElementById('categoryFormStatus');

    const getAdmin = () => {
        try {
            return JSON.parse(localStorage.getItem(storageKey)) || null;
        } catch {
            return null;
        }
    };

    const saveAdmin = (admin) => {
        localStorage.setItem(storageKey, JSON.stringify(admin));
    };

    const clearAdmin = () => {
        localStorage.removeItem(storageKey);
    };

    const showDashboard = (isVisible) => {
        if (authShell) {
            authShell.hidden = isVisible;
        }

        if (dashboard) {
            dashboard.classList.toggle('active', isVisible);
        }
        document.body.classList.toggle('admin-logged-in', isVisible);
        const logoutBtn = document.getElementById('adminLogoutBtn');
        if (logoutBtn) {
            logoutBtn.style.display = isVisible ? 'inline-block' : 'none';
        }
    };

    const setFormStatus = (message, isError = false) => {
        if (!formStatus) {
            return;
        }

        formStatus.textContent = message;
        formStatus.style.color = isError ? '#b91c1c' : '#475569';
    };

    const setRestaurantFormStatus = (message, isError = false) => {
        if (!restaurantFormStatus) {
            return;
        }

        restaurantFormStatus.textContent = message;
        restaurantFormStatus.style.color = isError ? '#b91c1c' : '#475569';
    };

    const setCategoryFormStatus = (message, isError = false) => {
        if (!categoryFormStatus) {
            return;
        }

        categoryFormStatus.textContent = message;
        categoryFormStatus.style.color = isError ? '#b91c1c' : '#475569';
    };

    const formatMoney = (value) => {
        const amount = Number(value);
        if (!Number.isFinite(amount)) {
            return '-';
        }

        return amount.toLocaleString(undefined, {
            style: 'currency',
            currency: 'USD',
            maximumFractionDigits: 2
        });
    };

    const formatStatus = (status) => String(status || '')
        .toLowerCase()
        .split('_')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');

    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));

    const loadAdminOptions = async () => {
        if (!categorySelect) {
            return;
        }

        try {
            const response = await fetch('/api/admin-options', { credentials: 'same-origin' });
            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load categories.');
            }

            const options = Array.isArray(data.categories) ? data.categories : [];
            categorySelect.innerHTML = '<option value="">Select category</option>';

            options.forEach((category) => {
                const option = document.createElement('option');
                option.value = String(category.categoryId);
                option.textContent = `${category.categoryName} (Restaurant ${category.restaurantId})`;
                categorySelect.appendChild(option);
            });
        } catch (error) {
            setFormStatus(error.message || 'Unable to load categories.', true);
        }
    };

    const loadMenuItems = async () => {
        if (!menuTableBody) {
            return;
        }

        try {
            const response = await fetch('/api/menu-items', { credentials: 'same-origin' });
            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load menu items.');
            }

            const items = Array.isArray(data) ? data : [];

            if (items.length === 0) {
                menuTableBody.innerHTML = '<tr><td colspan="6">No menu items found.</td></tr>';
                return;
            }

            menuTableBody.innerHTML = items.map((item) => `
                <tr>
                    <td>${item.itemCode ?? ''}</td>
                    <td>${escapeHtml(item.itemName)}</td>
                    <td>${escapeHtml(item.categoryName)}</td>
                    <td>${formatMoney(item.price)}</td>
                    <td>
                        <span class="pill">Available</span>
                    </td>
                    <td>
                        <button class="admin-btn danger table-action-btn" type="button" data-action="delete-menu-item" data-item-code="${item.itemCode}" data-item-name="${escapeHtml(item.itemName)}">Delete</button>
                    </td>
                </tr>
            `).join('');
        } catch (error) {
            menuTableBody.innerHTML = `<tr><td colspan="6">${error.message || 'Unable to load menu items.'}</td></tr>`;
        }
    };

    if (menuTableBody) {
        menuTableBody.addEventListener('click', async (event) => {
            const button = event.target.closest('button[data-action="delete-menu-item"]');
            if (!button) {
                return;
            }

            const itemCode = Number(button.dataset.itemCode);
            const itemName = button.dataset.itemName || `item ${itemCode}`;

            if (!itemCode) {
                setFormStatus('Invalid item selected for delete.', true);
                return;
            }

            const confirmed = window.confirm(`Delete ${itemName}?`);
            if (!confirmed) {
                return;
            }

            button.disabled = true;
            button.textContent = 'Deleting...';
            setFormStatus(`Deleting ${itemName}...`);

            try {
                const response = await fetch(`/api/menu-items/${itemCode}`, {
                    method: 'DELETE',
                    credentials: 'same-origin'
                });
                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to delete menu item.');
                }

                setFormStatus(`${itemName} deleted successfully.`);
                await loadMenuItems();
            } catch (error) {
                button.disabled = false;
                button.textContent = 'Delete';
                setFormStatus(error.message || 'Unable to delete menu item.', true);
            }
        });
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            loginStatus.textContent = 'Signing in...';
            loginStatus.style.color = '#0f172a';

            const payload = Object.fromEntries(new FormData(loginForm).entries());

            try {
                const response = await fetch('/api/admin/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to login.');
                }

                saveAdmin({
                    adminId: data.adminId,
                    adminName: data.adminName
                });

                showDashboard(true);
                await loadAdminOptions();
                await loadMenuItems();
                await Promise.all([
                    loadFraudFlags(),
                    loadCustomers(),
                    loadAdminOrders(),
                    loadDeliveryPartners(),
                    loadPaymentSummary(),
                    loadContactRequests()
                ]);
            } catch (error) {
                loginStatus.textContent = error.message || 'Unable to login.';
                loginStatus.style.color = '#b91c1c';
            }
        });
    }

    const logoutBtn = document.getElementById('adminLogoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            try {
                await fetch('/api/admin/logout', { method: 'POST' });
            } catch (e) {
                // ignore network errors when logging out
            }
            clearAdmin();
            showDashboard(false);
        });
    }

    if (menuItemForm) {
        menuItemForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            setFormStatus('Adding menu item...');

            const payload = Object.fromEntries(new FormData(menuItemForm).entries());

            try {
                const response = await fetch('/api/menu-items', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    credentials: 'same-origin'
                });

                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add menu item.');
                }

                setFormStatus('Menu item added successfully.');
                menuItemForm.reset();
                await loadMenuItems();
            } catch (error) {
                setFormStatus(error.message || 'Unable to add menu item.', true);
            }
        });
    }

    if (restaurantForm) {
        restaurantForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            setRestaurantFormStatus('Adding restaurant...');

            const payload = Object.fromEntries(new FormData(restaurantForm).entries());

            try {
                const response = await fetch('/api/restaurants', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    credentials: 'same-origin'
                });

                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add restaurant.');
                }

                setRestaurantFormStatus('Restaurant added successfully.');
                restaurantForm.reset();
                await loadAdminOptions();
            } catch (error) {
                setRestaurantFormStatus(error.message || 'Unable to add restaurant.', true);
            }
        });
    }

    if (categoryForm) {
        categoryForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            setCategoryFormStatus('Adding category...');

            const payload = Object.fromEntries(new FormData(categoryForm).entries());

            try {
                const response = await fetch('/api/categories', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    credentials: 'same-origin'
                });

                const data = await response.json().catch(() => ({}));

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add category.');
                }

                setCategoryFormStatus('Category added successfully.');
                categoryForm.reset();
                await loadAdminOptions();
                await loadMenuItems();
            } catch (error) {
                setCategoryFormStatus(error.message || 'Unable to add category.', true);
            }
        });
    }

    const bootstrapAdminSession = async () => {
        try {
            const response = await fetch('/api/admin/session', { credentials: 'same-origin' });
            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(data.message || 'No active admin session.');
            }

            saveAdmin({
                adminId: data.adminId,
                adminName: data.adminName
            });
            showDashboard(true);
            await loadAdminOptions();
            await loadMenuItems();
            // load other admin sections
            await Promise.all([
                loadFraudFlags(),
                loadCustomers(),
                loadAdminOrders(),
                loadDeliveryPartners(),
                loadPaymentSummary(),
                loadContactRequests()
            ]).catch(() => {});
            return;
        } catch {
            clearAdmin();
            showDashboard(false);
        }
    };

    const formatPrice = (value) => {
        const n = Number(value || 0);
        return isNaN(n) ? '-' : n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    };

    const loadFraudFlags = async () => {
        const fraudTableBody = document.getElementById('fraudTableBody');
        if (!fraudTableBody) return;

        try {
            const response = await fetch('/api/fraud-flags', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load fraud flags');

            if (!Array.isArray(data) || data.length === 0) {
                fraudTableBody.innerHTML = '<tr><td colspan="6">No active fraud flags.</td></tr>';
                return;
            }

            fraudTableBody.innerHTML = data.map((flag) => `
                <tr>
                    <td>${escapeHtml(flag.id)}</td>
                    <td>${escapeHtml(flag.customerName || 'Unknown')} (#${escapeHtml(flag.customerId)})</td>
                    <td><span class="pill ${flag.accountStatus === 'RESTRICTED' ? 'pill-danger' : 'pill-warning'}">${escapeHtml(flag.accountStatus || 'UNKNOWN')}</span></td>
                    <td>${escapeHtml(flag.reason || '')}</td>
                    <td>${flag.lastOrderTimestamp ? new Date(flag.lastOrderTimestamp).toLocaleString() : '-'}</td>
                    <td>
                        <button class="admin-btn" type="button" data-action="restrict-customer" data-customer-id="${flag.customerId}" style="padding:6px 10px; font-size:12px; margin-right:6px;">Restrict</button>
                        <button class="admin-btn secondary" type="button" data-action="clear-flag" data-flag-id="${flag.id}" style="padding:6px 10px; font-size:12px;">Clear</button>
                    </td>
                </tr>
            `).join('');
        } catch (error) {
            fraudTableBody.innerHTML = `<tr><td colspan="6">${error.message || 'Unable to load fraud flags.'}</td></tr>`;
        }
    };

    const loadCustomers = async () => {
        const customerTableBody = document.getElementById('customerTableBody');
        if (!customerTableBody) return;

        try {
            const response = await fetch('/api/customers', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load customers');

            if (!Array.isArray(data) || data.length === 0) {
                customerTableBody.innerHTML = '<tr><td colspan="7">No customers found.</td></tr>';
                return;
            }

            customerTableBody.innerHTML = data.map((customer) => `
                <tr>
                    <td>${escapeHtml(customer.customerName)} (#${escapeHtml(customer.customerId)})</td>
                    <td>${escapeHtml(customer.customerEmail || '-')}</td>
                    <td><span class="pill ${['RESTRICTED', 'SUSPENDED', 'BLOCKED'].includes(customer.accountStatus) ? 'pill-danger' : (customer.accountStatus === 'UNDER_REVIEW' ? 'pill-warning' : '')}">${escapeHtml(formatStatus(customer.accountStatus || 'ACTIVE'))}</span></td>
                    <td>${customer.totalOrders || 0}</td>
                    <td>${customer.cancelledOrders || 0}</td>
                    <td>${formatPrice(customer.totalSpent || 0)}</td>
                    <td>
                        <button class="admin-btn" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="ACTIVE" style="padding:6px 10px; font-size:12px; margin-right:6px;">Unblock</button>
                        <button class="admin-btn secondary" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="UNDER_REVIEW" style="padding:6px 10px; font-size:12px; margin-right:6px;">Review</button>
                        <button class="admin-btn secondary" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="SUSPENDED" style="padding:6px 10px; font-size:12px;">Suspend</button>
                    </td>
                </tr>
            `).join('');
        } catch (error) {
            customerTableBody.innerHTML = `<tr><td colspan="7">${error.message || 'Unable to load customers.'}</td></tr>`;
        }
    };

    const loadAdminOrders = async () => {
        const adminOrdersTableBody = document.getElementById('adminOrdersTableBody');
        if (!adminOrdersTableBody) return;

        try {
            const response = await fetch('/api/orders/admin', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load orders');

            if (!Array.isArray(data) || data.length === 0) {
                adminOrdersTableBody.innerHTML = '<tr><td colspan="7">No orders found.</td></tr>';
                return;
            }

            const renderOrderActions = (order) => {
                if (order.orderStatus === 'CONFIRMED') {
                    return `
                        <button class="admin-btn" type="button" data-action="set-order-status" data-order-id="${order.orderId}" data-status="ACCEPTED" style="padding:6px 10px; font-size:12px; margin-right:6px;">Accept</button>
                        <button class="admin-btn secondary" type="button" data-action="set-order-status" data-order-id="${order.orderId}" data-status="REJECTED" style="padding:6px 10px; font-size:12px;">Reject</button>
                    `;
                }

                if (order.orderStatus === 'ACCEPTED' && !order.deliveryPartnerId) {
                    return '<span class="pill">Available for Delivery Man</span>';
                }

                if (order.orderStatus === 'DELIVERED') {
                    return '<span class="pill">Completed</span>';
                }

                if (['REJECTED', 'CANCELLED'].includes(order.orderStatus)) {
                    return '<span class="pill pill-danger">Closed</span>';
                }

                return '<span class="pill pill-warning">In Progress</span>';
            };

            adminOrdersTableBody.innerHTML = data.map((order) => `
                <tr>
                    <td>#${escapeHtml(order.orderId)}<br><small>${new Date(order.orderTimestamp).toLocaleString()}</small></td>
                    <td>${escapeHtml(order.customerName || 'Unknown')} (#${escapeHtml(order.customerId || '-')})</td>
                    <td>${escapeHtml(order.items || '-')}</td>
                    <td><span class="pill">${escapeHtml(formatStatus(order.orderStatus))}</span></td>
                    <td><span class="pill">${escapeHtml(formatStatus(order.deliveryStatus || 'PENDING'))}</span><br><small>${escapeHtml(order.deliveryAddress || '-')}</small></td>
                    <td>${escapeHtml(order.deliveryPartnerName || '-')} ${order.deliveryPartnerId ? '(#' + escapeHtml(order.deliveryPartnerId) + ')' : ''}</td>
                    <td>
                        ${renderOrderActions(order)}
                    </td>
                </tr>
            `).join('');
        } catch (error) {
            adminOrdersTableBody.innerHTML = `<tr><td colspan="7">${error.message || 'Unable to load orders.'}</td></tr>`;
        }
    };

    const loadDeliveryPartners = async () => {
        const deliveryPartnersTableBody = document.getElementById('deliveryPartnersTableBody');
        if (!deliveryPartnersTableBody) return;

        try {
            const response = await fetch('/api/delivery-partners', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load delivery partners');

            if (!Array.isArray(data) || data.length === 0) {
                deliveryPartnersTableBody.innerHTML = '<tr><td colspan="4">No delivery partners found.</td></tr>';
                return;
            }

            deliveryPartnersTableBody.innerHTML = data.map((p) => `
                <tr>
                    <td>${escapeHtml(p.partnerId)}</td>
                    <td>${escapeHtml(p.partnerName)}</td>
                    <td>${escapeHtml(p.phoneNo)}</td>
                    <td><span class="pill ${p.availabilityStatus === 'ON_DELIVERY' ? 'pill-warning' : ''}">${escapeHtml(p.availabilityStatus || '')}</span></td>
                </tr>
            `).join('');
        } catch (error) {
            deliveryPartnersTableBody.innerHTML = `<tr><td colspan="4">${error.message || 'Unable to load delivery partners.'}</td></tr>`;
        }
    };

    const loadPaymentSummary = async () => {
        const paymentSummaryBody = document.getElementById('paymentSummaryBody');
        if (!paymentSummaryBody) return;

        try {
            const response = await fetch('/api/payments/summary', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load payment summary');

            if (!Array.isArray(data) || data.length === 0) {
                paymentSummaryBody.innerHTML = '<tr><td colspan="3">No payment data found.</td></tr>';
                return;
            }

            paymentSummaryBody.innerHTML = data.map((item) => `
                <tr>
                    <td>${escapeHtml(item.paymentMode || 'Unknown')}</td>
                    <td>${escapeHtml(item.totalTransactions)}</td>
                    <td>${formatPrice(item.totalAmount || 0)}</td>
                </tr>
            `).join('');
        } catch (error) {
            paymentSummaryBody.innerHTML = `<tr><td colspan="3">${error.message || 'Unable to load payment summary.'}</td></tr>`;
        }
    };

    const truncateText = (value, maxLength = 90) => {
        const text = String(value || '');
        return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
    };

    const loadContactRequests = async () => {
        const contactRequestsTableBody = document.getElementById('contactRequestsTableBody');
        if (!contactRequestsTableBody) return;

        try {
            const response = await fetch('/api/contact-requests', { credentials: 'same-origin' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Unable to load contact requests');

            if (!Array.isArray(data) || data.length === 0) {
                contactRequestsTableBody.innerHTML = '<tr><td colspan="6">No contact requests found.</td></tr>';
                return;
            }

            contactRequestsTableBody.innerHTML = data.map((request) => `
                <tr>
                    <td>${request.id}</td>
                    <td>${escapeHtml(request.name || '-')}</td>
                    <td>${escapeHtml(request.email || '-')}</td>
                    <td>${escapeHtml(truncateText(request.message || '-'))}</td>
                    <td>${request.createdAt ? new Date(request.createdAt).toLocaleString() : '-'}</td>
                    <td>
                        <button class="admin-btn" type="button" data-action="view-contact-request" data-contact-id="${request.id}" data-contact-name="${escapeHtml(request.name || '')}" data-contact-email="${escapeHtml(request.email || '')}" data-contact-message="${escapeHtml(request.message || '')}" data-contact-created-at="${request.createdAt || ''}" style="padding:6px 10px; font-size:12px; margin-right:6px;">View</button>
                        <button class="admin-btn danger" type="button" data-action="delete-contact-request" data-contact-id="${request.id}" data-contact-name="${escapeHtml(request.name || 'contact request')}" style="padding:6px 10px; font-size:12px;">Delete</button>
                    </td>
                </tr>
            `).join('');
        } catch (error) {
            contactRequestsTableBody.innerHTML = `<tr><td colspan="6">${error.message || 'Unable to load contact requests.'}</td></tr>`;
        }
    };

    // Wire admin event handlers for the newly added sections
    (function wireAdminEvents() {
        const fraudScanForm = document.getElementById('fraudScanForm');
        const refreshFraudButton = document.getElementById('refreshFraudFlags');
        const refreshAdminDataButton = document.getElementById('refreshAdminData');
        const assignDeliveryForm = document.getElementById('assignDeliveryForm');
        const deliveryPartnerForm = document.getElementById('deliveryPartnerForm');
        const fraudTableBody = document.getElementById('fraudTableBody');
        const customerTableBody = document.getElementById('customerTableBody');
        const adminOrdersTableBody = document.getElementById('adminOrdersTableBody');
        const contactRequestsTableBody = document.getElementById('contactRequestsTableBody');

        if (fraudScanForm) {
            fraudScanForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const payload = Object.fromEntries(new FormData(fraudScanForm).entries());
                const customerId = Number(payload.customerId);
                if (!customerId) {
                    setFormStatus('Valid customer ID is required for fraud scan.', true);
                    return;
                }

                try {
                    const response = await fetch(`/api/fraud-detection/run/${customerId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || 'Unable to run fraud scan');

                    setFormStatus(data.flagged ? `Fraud flagged: ${data.reasons.join(' | ')}` : `No fraud signal for ${customerId}.`);
                    fraudScanForm.reset();
                    await loadFraudFlags();
                } catch (error) {
                    setFormStatus(error.message || 'Unable to run fraud scan.', true);
                }
            });
        }

        if (refreshFraudButton) {
            refreshFraudButton.addEventListener('click', async () => {
                await loadFraudFlags();
                setFormStatus('Fraud flags refreshed.');
            });
        }

        if (refreshAdminDataButton) {
            refreshAdminDataButton.addEventListener('click', async () => {
                await Promise.all([loadFraudFlags(), loadCustomers(), loadAdminOrders(), loadDeliveryPartners(), loadPaymentSummary(), loadContactRequests()]);
                setFormStatus('Admin data refreshed.');
            });
        }

        if (assignDeliveryForm) {
            assignDeliveryForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const payload = Object.fromEntries(new FormData(assignDeliveryForm).entries());
                try {
                    const response = await fetch('/api/delivery/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: Number(payload.orderId), partnerId: Number(payload.partnerId) }) });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || 'Unable to assign delivery partner');
                    setFormStatus(`Partner ${data.partnerId} assigned to order ${data.orderId}.`);
                    assignDeliveryForm.reset();
                    await Promise.all([loadAdminOrders(), loadDeliveryPartners()]);
                } catch (error) {
                    setFormStatus(error.message || 'Unable to assign delivery partner.', true);
                }
            });
        }

        if (deliveryPartnerForm) {
            deliveryPartnerForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const payload = Object.fromEntries(new FormData(deliveryPartnerForm).entries());
                try {
                    const response = await fetch('/api/delivery-partners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || 'Unable to add partner');
                    setFormStatus('Delivery partner added successfully.');
                    deliveryPartnerForm.reset();
                    await loadDeliveryPartners();
                } catch (error) {
                    setFormStatus(error.message || 'Unable to add delivery partner.', true);
                }
            });
        }

        if (fraudTableBody) {
            fraudTableBody.addEventListener('click', async (event) => {
                const button = event.target.closest('button[data-action]');
                if (!button) return;

                if (button.dataset.action === 'restrict-customer') {
                    const customerId = Number(button.dataset.customerId);
                    try {
                        const response = await fetch(`/api/fraud-flags/${customerId}/restrict`, { method: 'PUT' });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.message || 'Unable to restrict customer');
                        setFormStatus(`Customer ${customerId} restricted.`);
                        await loadFraudFlags();
                        await loadCustomers();
                    } catch (error) {
                        setFormStatus(error.message || 'Unable to restrict customer.', true);
                    }
                    return;
                }

                if (button.dataset.action === 'clear-flag') {
                    const flagId = Number(button.dataset.flagId);
                    try {
                        const response = await fetch(`/api/fraud-flags/${flagId}`, { method: 'DELETE' });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.message || 'Unable to clear fraud flag');
                        setFormStatus(`Fraud flag ${flagId} cleared.`);
                        await loadFraudFlags();
                    } catch (error) {
                        setFormStatus(error.message || 'Unable to clear fraud flag.', true);
                    }
                }
            });
        }

        if (customerTableBody) {
            customerTableBody.addEventListener('click', async (event) => {
                const button = event.target.closest('button[data-action="set-customer-status"]');
                if (!button) return;
                const customerId = Number(button.dataset.customerId);
                const accountStatus = button.dataset.status;
                try {
                    const response = await fetch(`/api/customers/${customerId}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountStatus }) });
                    const data = await response.json();
                    if (!response.ok) throw new Error(data.message || 'Unable to update customer status');
                    setFormStatus(`Customer ${customerId} status updated to ${accountStatus}.`);
                    await Promise.all([loadCustomers(), loadFraudFlags()]);
                } catch (error) {
                    setFormStatus(error.message || 'Unable to update customer status.', true);
                }
            });
        }

        if (adminOrdersTableBody) {
            adminOrdersTableBody.addEventListener('click', async (event) => {
                const button = event.target.closest('button[data-action]');
                if (!button) return;
                const orderId = Number(button.dataset.orderId);

                if (button.dataset.action === 'set-order-status') {
                    const orderStatus = button.dataset.status;
                    try {
                        const response = await fetch(`/api/orders/${orderId}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderStatus }) });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.message || 'Unable to update order status');
                        setFormStatus(`Order ${orderId} status updated to ${orderStatus}.`);
                        await loadAdminOrders();
                    } catch (error) {
                        setFormStatus(error.message || 'Unable to update order status.', true);
                    }
                    return;
                }

                if (button.dataset.action === 'set-delivery-status') {
                    const deliveryStatus = button.dataset.deliveryStatus;
                    try {
                        const response = await fetch(`/api/delivery/${orderId}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deliveryStatus }) });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.message || 'Unable to update delivery status');
                        setFormStatus(`Order ${orderId} delivery marked ${deliveryStatus}.`);
                        await Promise.all([loadAdminOrders(), loadDeliveryPartners()]);
                    } catch (error) {
                        setFormStatus(error.message || 'Unable to update delivery status.', true);
                    }
                }
            });
        }

        if (contactRequestsTableBody) {
            contactRequestsTableBody.addEventListener('click', async (event) => {
                const button = event.target.closest('button[data-action]');
                if (!button) return;

                const contactId = Number(button.dataset.contactId);
                const contactRequestStatus = document.getElementById('contactRequestStatus');

                if (button.dataset.action === 'view-contact-request') {
                    const createdAt = button.dataset.contactCreatedAt
                        ? new Date(button.dataset.contactCreatedAt).toLocaleString()
                        : '-';
                    window.alert([
                        `ID: ${contactId}`,
                        `Name: ${button.dataset.contactName || '-'}`,
                        `Email: ${button.dataset.contactEmail || '-'}`,
                        `Created At: ${createdAt}`,
                        '',
                        'Message:',
                        button.dataset.contactMessage || '-'
                    ].join('\n'));

                    if (contactRequestStatus) {
                        contactRequestStatus.textContent = `Opened contact request #${contactId}.`;
                        contactRequestStatus.style.color = '#475569';
                    }
                    return;
                }

                if (button.dataset.action === 'delete-contact-request') {
                    const contactName = button.dataset.contactName || `request ${contactId}`;
                    const confirmed = window.confirm(`Delete contact request from ${contactName}?`);
                    if (!confirmed) return;

                    try {
                        const response = await fetch(`/api/contact-requests/${contactId}`, {
                            method: 'DELETE',
                            credentials: 'same-origin'
                        });
                        const data = await response.json();
                        if (!response.ok) throw new Error(data.message || 'Unable to delete contact request');

                        if (contactRequestStatus) {
                            contactRequestStatus.textContent = `Contact request #${contactId} deleted.`;
                            contactRequestStatus.style.color = '#475569';
                        }
                        await loadContactRequests();
                    } catch (error) {
                        if (contactRequestStatus) {
                            contactRequestStatus.textContent = error.message || 'Unable to delete contact request.';
                            contactRequestStatus.style.color = '#b91c1c';
                        } else {
                            setFormStatus(error.message || 'Unable to delete contact request.', true);
                        }
                    }
                }
            });
        }
    })();

    bootstrapAdminSession();
})();
