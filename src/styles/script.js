const imageMap = {
    pizza: 'https://placehold.co/600x400/f28b30/ffffff?text=Pizzaa',
    burger: 'https://placehold.co/600x400/6b4f2a/ffffff?text=Burger',
    sandwich: 'https://placehold.co/600x400/4b8f6b/ffffff?text=Sandwich',
    drinks: 'https://placehold.co/600x400/0ea5e9/ffffff?text=Drinks',
    dessert: 'https://placehold.co/600x400/f472b6/ffffff?text=Dessert',
    other: 'https://placehold.co/600x400/64748b/ffffff?text=Food'
};

const storageKey = 'foodie-cart';
const userStorageKey = 'food-delivery-user';
const cancellationWindowMs = 10 * 60 * 1000;

const formatPrice = (value) => `$${Number(value || 0).toFixed(2)}`;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[char]));

const formatStatus = (status) => String(status || '')
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const renderDeliveryStatusButton = (deliveryStatus) => {
    const normalizedStatus = String(deliveryStatus || '').toUpperCase();

    if (normalizedStatus === 'CONFIRMED') {
        return '<button class="btn btn-success delivery-status-btn" type="button">Delivery: Confirmed</button>';
    }

    if (normalizedStatus === 'CANCELLED') {
        return '<button class="btn btn-danger delivery-status-btn" type="button">Delivery: Cancelled</button>';
    }

    return '';
};

const getOrderAgeMs = (orderTimestamp) => {
    const createdAt = new Date(orderTimestamp).getTime();
    return Number.isNaN(createdAt) ? Number.POSITIVE_INFINITY : Date.now() - createdAt;
};

const isOrderWithinCancellationWindow = (order) => (
    ['CONFIRMED', 'ACCEPTED'].includes(order.orderStatus)
    && getOrderAgeMs(order.orderTimestamp) <= cancellationWindowMs
);

const normalizeCategoryKey = (categoryName) => {
    const value = String(categoryName || '').toLowerCase();

    if (value.includes('pizza')) {
        return 'pizza';
    }

    if (value.includes('burger')) {
        return 'burger';
    }

    if (value.includes('sandwich')) {
        return 'sandwich';
    }

    if (value.includes('drink')) {
        return 'drinks';
    }

    if (value.includes('dessert')) {
        return 'dessert';
    }

    return 'other';
};

const normalizeMenuItem = (item) => {
    const categoryKey = normalizeCategoryKey(item.categoryName);

    return {
        id: Number(item.itemCode),
        name: item.itemName,
        category: categoryKey,
        price: Number(item.price),
        description: item.description || `${item.categoryName || 'Food'} special${item.restaurantName ? ` from ${item.restaurantName}` : ''}`,
        imageUrl: item.imageUrl || imageMap[categoryKey] || imageMap.other,
        restaurantId: item.restaurantId,
        categoryId: item.categoryId
    };
};

const getCategoryLabel = (category) => {
    const labels = {
        pizza: 'Pizza',
        burger: 'Burgers',
        sandwich: 'Sandwiches',
        drinks: 'Drinks',
        dessert: 'Dessert',
        other: 'Other'
    };

    return labels[category] || String(category || 'Other').replace(/^./, (char) => char.toUpperCase());
};

const groupMenuItemsByCategory = (items) => {
    return items.reduce((groups, item) => {
        if (!groups[item.category]) {
            groups[item.category] = [];
        }

        groups[item.category].push(item);
        return groups;
    }, {});
};

const getCart = () => {
    try {
        return JSON.parse(localStorage.getItem(storageKey)) || [];
    } catch {
        return [];
    }
};

const getCurrentUser = () => {
    try {
        return JSON.parse(localStorage.getItem(userStorageKey)) || null;
    } catch {
        return null;
    }
};

const saveCart = (cart) => {
    localStorage.setItem(storageKey, JSON.stringify(cart));
};

const getMenuItems = async () => {
    try {
        const response = await fetch('/api/menu-items');
        if (!response.ok) {
            throw new Error('Unable to load menu items');
        }

        const items = await response.json();
        return items.map(normalizeMenuItem);
    } catch {
        return [];
    }
};

const loadAdminOptions = async () => {
    try {
        const response = await fetch('/api/admin-options');
        if (!response.ok) {
            throw new Error('Unable to load admin options');
        }

        return await response.json();
    } catch {
        return { restaurants: [], categories: [] };
    }
};

const renderFoodCards = (container, items) => {
    if (!container) {
        return;
    }

    if (items.length === 0) {
        container.innerHTML = '<p class="empty-cart-message">No menu items found in database.</p>';
        return;
    }

    const groupedItems = groupMenuItemsByCategory(items);
    const orderedCategories = Object.keys(groupedItems);

    container.innerHTML = orderedCategories.map((category) => {
        const categoryItems = groupedItems[category];

        return `
            <section class="menu-category-section">
                <div class="menu-category-header">
                    <h2>${getCategoryLabel(category)}</h2>
                    <span>${categoryItems.length} item${categoryItems.length === 1 ? '' : 's'}</span>
                </div>
                <div class="food-grid menu-category-grid">
                    ${categoryItems.map((item) => `
                        <article class="food-card">
                            <img src="${escapeHtml(item.imageUrl || imageMap[item.category] || imageMap.other)}" alt="${escapeHtml(item.name)}">
                            <div class="food-info">
                                <div class="food-code">Food Code: ${item.id}</div>
                                <h3>Food Name: ${escapeHtml(item.name)}</h3>
                                <p class="food-price">Price: ${formatPrice(item.price)}</p>
                                <p class="food-description">Description: ${escapeHtml(item.description)}</p>
                                <button class="add-to-cart" data-id="${item.id}">Add to Cart</button>
                            </div>
                        </article>
                    `).join('')}
                </div>
            </section>
        `;
    }).join('');
};

const updateCartCount = () => {
    const cart = getCart();
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    document.querySelectorAll('.cart-count').forEach((element) => {
        element.textContent = String(count);
    });
};

const renderCart = () => {
    const cartItems = document.getElementById('cartItems');
    const cartTotal = document.getElementById('cartTotal');

    if (!cartItems || !cartTotal) {
        return;
    }

    const cart = getCart();

    if (cart.length === 0) {
        cartItems.innerHTML = '<p class="empty-cart-message">Your cart is empty</p>';
        cartTotal.textContent = '0.00';
        updateCartCount();
        return;
    }

    const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

    cartItems.innerHTML = cart.map((item) => `
        <div class="cart-item">
            <div class="item-info">
                <h4>${escapeHtml(item.name)}</h4>
                <span class="item-price">${formatPrice(item.price)}</span>
            </div>
            <div class="item-quantity">
                <button class="quantity-btn" data-action="decrease" data-id="${item.id}">-</button>
                <span class="quantity">${item.quantity}</span>
                <button class="quantity-btn" data-action="increase" data-id="${item.id}">+</button>
            </div>
            <button class="remove-item" data-action="remove" data-id="${item.id}">×</button>
        </div>
    `).join('');

    cartTotal.textContent = total.toFixed(2);
    updateCartCount();
};

const addToCart = (id) => {
    const product = window.__menuCatalog?.find((item) => item.id === Number(id));

    if (!product) {
        return;
    }

    const cart = getCart();
    const existingItem = cart.find((item) => item.id === product.id);

    if (existingItem) {
        existingItem.quantity += 1;
    } else {
        cart.push({ ...product, quantity: 1 });
    }

    saveCart(cart);
    renderCart();
};

const changeCartQuantity = (id, action) => {
    const cart = getCart();
    const item = cart.find((entry) => entry.id === Number(id));

    if (!item) {
        return;
    }

    if (action === 'increase') {
        item.quantity += 1;
    }

    if (action === 'decrease') {
        item.quantity -= 1;
        if (item.quantity <= 0) {
            const index = cart.findIndex((entry) => entry.id === item.id);
            cart.splice(index, 1);
        }
    }

    if (action === 'remove') {
        const index = cart.findIndex((entry) => entry.id === item.id);
        cart.splice(index, 1);
    }

    saveCart(cart);
    renderCart();
};

const openCart = () => {
    const modal = document.getElementById('cartModal');
    if (modal) {
        modal.style.display = 'flex';
        renderCart();
    }
};

const closeCart = () => {
    const modal = document.getElementById('cartModal');
    if (modal) {
        modal.style.display = 'none';
    }
};

const setupCart = () => {
    const cartLink = document.getElementById('cartLink');
    const closeCartButton = document.getElementById('closeCart');
    const checkoutButton = document.getElementById('checkoutBtn');

    if (cartLink) {
        cartLink.addEventListener('click', (event) => {
            event.preventDefault();
            openCart();
        });
    }

    if (closeCartButton) {
        closeCartButton.addEventListener('click', closeCart);
    }

    if (checkoutButton) {
        checkoutButton.addEventListener('click', async () => {
            const cart = getCart();
            if (cart.length === 0) {
                return;
            }

            const currentUser = getCurrentUser();
            if (!currentUser?.customerId) {
                alert('Please login first so we can use your account for this order.');
                return;
            }

            const deliveryAddress = prompt('Enter your delivery address:');
            if (!deliveryAddress || !deliveryAddress.trim()) {
                alert('Delivery address is required.');
                return;
            }

            const customerPhone = prompt('Enter your phone number:');
            if (!customerPhone || !customerPhone.trim()) {
                alert('Phone number is required.');
                return;
            }

            try {
                const response = await fetch('/api/orders/confirm', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        customerId: Number(currentUser.customerId),
                        deliveryAddress: deliveryAddress.trim(),
                        customerPhone: customerPhone.trim(),
                        paymentMode: 'Cash On Delivery',
                        items: cart.map((item) => ({
                            itemCode: item.id,
                            quantity: item.quantity
                        }))
                    })
                });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to confirm order.');
            }

                alert(`Order confirmed. Order ID: ${data.orderId}`);
                saveCart([]);
                renderCart();
                closeCart();
                loadCustomerOrders(currentUser.customerId);
            } catch (error) {
                alert(error.message);
            }
        });
    }

    document.addEventListener('click', (event) => {
        const addButton = event.target.closest('.add-to-cart');
        if (addButton) {
            addToCart(addButton.dataset.id);
            return;
        }

        const actionButton = event.target.closest('[data-action]');
        if (actionButton) {
            changeCartQuantity(actionButton.dataset.id, actionButton.dataset.action);
        }
    });
};

const setupMenuFilters = () => {
    const filterContainer = document.querySelector('.filter-buttons');
    const menuContainer = document.getElementById('menuFoods');

    if (!menuContainer || !filterContainer) {
        return;
    }

    const catalog = window.__menuCatalog || [];
    const categories = [...new Set(catalog.map((item) => item.category))];

    filterContainer.innerHTML = `
        <button class="filter-btn active" data-category="all">All Categories</button>
        ${categories.map((category) => `<button class="filter-btn" data-category="${escapeHtml(category)}">${escapeHtml(getCategoryLabel(category))}</button>`).join('')}
    `;

    const filterButtons = filterContainer.querySelectorAll('.filter-btn');

    const renderByCategory = (category) => {
        const liveCatalog = window.__menuCatalog || [];
        const filteredItems = category === 'all'
            ? liveCatalog
            : liveCatalog.filter((item) => item.category === category);

        renderFoodCards(menuContainer, filteredItems);
    };

    filterButtons.forEach((button) => {
        button.addEventListener('click', () => {
            filterButtons.forEach((entry) => entry.classList.remove('active'));
            button.classList.add('active');
            renderByCategory(button.dataset.category);
        });
    });

    renderByCategory('all');
};

const setupFeaturedFoods = () => {
    const featuredContainer = document.getElementById('featuredFoods');
    if (featuredContainer) {
        const catalog = window.__menuCatalog || [];
        renderFoodCards(featuredContainer, catalog.slice(0, 3));
    }
};

const renderAccountPanel = () => {
    const accountPanelBody = document.getElementById('accountPanelBody');
    const accountPanel = document.getElementById('accountPanel');

    if (!accountPanelBody || !accountPanel) {
        return;
    }

    const currentUser = getCurrentUser();

    if (!currentUser) {
        accountPanelBody.innerHTML = `
            <div class="account-empty">
                You are not logged in. Please login to keep your orders under your account.
            </div>
        `;
        return;
    }

    accountPanelBody.innerHTML = `
        <div class="account-badge">Logged In</div>
        <div class="account-row">
            <strong>Name</strong>
            ${escapeHtml(currentUser.customerName || 'Unknown')}
        </div>
        <div class="account-row">
            <strong>Email</strong>
            ${escapeHtml(currentUser.customerEmail || 'Unknown')}
        </div>
        <div class="account-row">
            <strong>Customer ID</strong>
            ${escapeHtml(currentUser.customerId || '-')}
        </div>
        <button class="logout-btn" type="button" id="logoutBtn">Logout</button>
        <div class="customer-orders" id="customerOrders">
            <strong>Recent Orders</strong>
            <p class="account-empty">Loading orders...</p>
        </div>
    `;

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            localStorage.removeItem(userStorageKey);
            renderAccountPanel();
        });
    }

    loadCustomerOrders(currentUser.customerId);
};

const loadCustomerOrders = async (customerId) => {
    const container = document.getElementById('customerOrders');
    if (!container || !customerId) {
        return;
    }

    try {
        const response = await fetch(`/api/orders/customer/${customerId}`);
        const rows = await response.json();

        if (!response.ok) {
            throw new Error(rows.message || 'Unable to load orders.');
        }

        const orderMap = rows.reduce((orders, row) => {
            if (!orders[row.orderId]) {
                orders[row.orderId] = {
                    orderId: row.orderId,
                    orderTimestamp: row.orderTimestamp,
                    cancellationExpiresAt: row.cancellationExpiresAt,
                    canCancel: Boolean(row.canCancel),
                    orderStatus: row.orderStatus,
                    deliveryStatus: row.deliveryStatus,
                    deliveryAddress: row.deliveryAddress,
                    totalAmount: row.totalAmount,
                    items: []
                };
            }

            if (row.itemName) {
                orders[row.orderId].items.push(`${row.itemName} x${row.quantity}`);
            }

            return orders;
        }, {});

        const orders = Object.values(orderMap).slice(0, 5);
        if (orders.length === 0) {
            container.innerHTML = '<strong>Recent Orders</strong><p class="account-empty">No orders yet.</p>';
            return;
        }

        container.innerHTML = `
            <strong>Recent Orders</strong>
            ${orders.map((order) => {
                const canCancel = order.canCancel && isOrderWithinCancellationWindow(order);
                const canRequestCancellation = ['CONFIRMED', 'ACCEPTED'].includes(order.orderStatus);
                const cancellationExpiresAt = new Date(order.cancellationExpiresAt || new Date(order.orderTimestamp).getTime() + cancellationWindowMs);
                const cancellationNote = canRequestCancellation
                    ? `<div><small>${canCancel ? 'Cancel by' : 'Cancellation time expired at'} ${cancellationExpiresAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></div>`
                    : '';
                return `
                    <div class="customer-order-card">
                        <div><b>#${order.orderId}</b> ${escapeHtml(formatStatus(order.orderStatus))}</div>
                        <div>${escapeHtml(order.items.join(', ') || 'Items unavailable')}</div>
                        <div>${formatPrice(order.totalAmount)} · Delivery: ${escapeHtml(formatStatus(order.deliveryStatus || 'PENDING'))}</div>
                        ${renderDeliveryStatusButton(order.deliveryStatus)}
                        ${cancellationNote}
                        ${canCancel ? `<button class="order-cancel-btn" type="button" data-order-id="${order.orderId}">Cancel Order</button>` : ''}
                    </div>
                `;
            }).join('')}
        `;

        const nextExpiryMs = orders
            .filter((order) => order.canCancel && isOrderWithinCancellationWindow(order))
            .map((order) => cancellationWindowMs - getOrderAgeMs(order.orderTimestamp))
            .filter((remainingMs) => remainingMs > 0)
            .sort((a, b) => a - b)[0];

        if (nextExpiryMs) {
            window.setTimeout(() => loadCustomerOrders(customerId), nextExpiryMs + 1000);
        }
    } catch (error) {
        container.innerHTML = `<strong>Recent Orders</strong><p class="account-empty">${escapeHtml(error.message)}</p>`;
    }
};

document.addEventListener('click', async (event) => {
    const cancelButton = event.target.closest('.order-cancel-btn');
    if (!cancelButton) {
        return;
    }

    const currentUser = getCurrentUser();
    if (!currentUser?.customerId) {
        alert('Please login first.');
        return;
    }

    const confirmed = confirm('Cancel this order?');
    if (!confirmed) {
        return;
    }

    cancelButton.disabled = true;
    cancelButton.textContent = 'Cancelling...';

    try {
        const response = await fetch(`/api/orders/${cancelButton.dataset.orderId}/cancel`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ customerId: Number(currentUser.customerId) })
        });
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Unable to cancel order.');
        }

        alert(data.message || 'Order cancelled successfully.');
        loadCustomerOrders(currentUser.customerId);
    } catch (error) {
        alert(error.message);
        cancelButton.disabled = false;
        cancelButton.textContent = 'Cancel Order';
    }
});

const setupContactForm = () => {
    const contactForm = document.getElementById('contactForm');
    if (!contactForm) {
        return;
    }

    let contactStatus = document.getElementById('contactStatus');
    if (!contactStatus) {
        contactStatus = document.createElement('div');
        contactStatus.id = 'contactStatus';
        contactStatus.style.marginTop = '12px';
        contactStatus.style.fontWeight = '600';
        contactForm.appendChild(contactStatus);
    }

    contactForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const name = contactForm.name.value.trim();
        const email = contactForm.email.value.trim();
        const message = contactForm.message.value.trim();

        if (!name || !email || !message) {
            contactStatus.textContent = 'Please fill in all fields.';
            contactStatus.style.color = '#b91c1c';
            return;
        }

        contactStatus.textContent = 'Sending...';
        contactStatus.style.color = '#0f172a';

        try {
            const response = await fetch('/api/contact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, email, message })
            });

            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(data.message || 'Unable to send your message.');
            }

            contactForm.reset();
            contactStatus.textContent = 'Thanks for reaching out. Your message was saved.';
            contactStatus.style.color = '#166534';
        } catch (error) {
            contactStatus.textContent = error.message || 'Unable to send your message.';
            contactStatus.style.color = '#b91c1c';
        }
    });
};

const setupAdminPanel = async () => {
    const menuItemForm = document.getElementById('menuItemForm');
    const restaurantForm = document.getElementById('restaurantForm');
    const categoryForm = document.getElementById('categoryForm');
    const menuTableBody = document.getElementById('menuTableBody');
    const fraudTableBody = document.getElementById('fraudTableBody');
    const fraudScanForm = document.getElementById('fraudScanForm');
    const refreshFraudButton = document.getElementById('refreshFraudFlags');
    const customerTableBody = document.getElementById('customerTableBody');
    const adminOrdersTableBody = document.getElementById('adminOrdersTableBody');
    const deliveryPartnersTableBody = document.getElementById('deliveryPartnersTableBody');
    const paymentSummaryBody = document.getElementById('paymentSummaryBody');
    const assignDeliveryForm = document.getElementById('assignDeliveryForm');
    const refreshAdminDataButton = document.getElementById('refreshAdminData');
    const deliveryPartnerForm = document.getElementById('deliveryPartnerForm');
    const menuStatus = document.getElementById('formStatus');
    const categorySelect = document.getElementById('categoryId');

    if (!menuItemForm || !menuTableBody) {
        return;
    }

    let editingItemCode = null;

    const renderAdminMenuItems = (items) => {
        if (items.length === 0) {
            menuTableBody.innerHTML = '<tr><td colspan="6">No items yet.</td></tr>';
            return;
        }

        menuTableBody.innerHTML = items.map((item) => `
            <tr>
                <td>${item.id}</td>
                <td>${item.name}</td>
                <td><span class="pill">${item.category}</span></td>
                <td>${item.restaurantId || '-'}</td>
                <td>${formatPrice(item.price)}</td>
                <td>
                    <button class="admin-btn" type="button" data-action="edit-item" data-id="${item.id}" style="padding:6px 12px; font-size:12px; margin-right:6px;">Edit</button>
                    <button class="admin-btn secondary" type="button" data-action="delete-item" data-id="${item.id}" style="padding:6px 12px; font-size:12px;">Delete</button>
                </td>
            </tr>
        `).join('');
    };

    const refreshOptions = async () => {
        const options = await loadAdminOptions();

        if (categorySelect) {
            categorySelect.innerHTML = '<option value="">Select category</option>' + options.categories.map((category) => `
                <option value="${category.categoryId}">${category.categoryName} (Restaurant ${category.restaurantId})</option>
            `).join('');
        }

        return options;
    };

    const refreshMenuItems = async () => {
        const items = await getMenuItems();
        window.__menuCatalog = items;
        renderAdminMenuItems(items);
        return items;
    };

    const renderFraudFlags = (flags) => {
        if (!fraudTableBody) {
            return;
        }

        if (flags.length === 0) {
            fraudTableBody.innerHTML = '<tr><td colspan="6">No active fraud flags.</td></tr>';
            return;
        }

        fraudTableBody.innerHTML = flags.map((flag) => `
            <tr>
                <td>${flag.id}</td>
                <td>${flag.customerName || 'Unknown'} (#${flag.customerId})</td>
                <td><span class="pill ${flag.accountStatus === 'RESTRICTED' ? 'pill-danger' : 'pill-warning'}">${flag.accountStatus || 'UNKNOWN'}</span></td>
                <td>${flag.reason}</td>
                <td>${flag.lastOrderTimestamp ? new Date(flag.lastOrderTimestamp).toLocaleString() : '-'}</td>
                <td>
                    <button class="admin-btn" type="button" data-action="restrict-customer" data-customer-id="${flag.customerId}" style="padding:6px 10px; font-size:12px; margin-right:6px;">Restrict</button>
                    <button class="admin-btn secondary" type="button" data-action="clear-flag" data-flag-id="${flag.id}" style="padding:6px 10px; font-size:12px;">Clear</button>
                </td>
            </tr>
        `).join('');
    };

    const refreshFraudFlags = async () => {
        if (!fraudTableBody) {
            return;
        }

        try {
            const response = await fetch('/api/fraud-flags');
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load fraud flags');
            }

            renderFraudFlags(data);
        } catch (error) {
            fraudTableBody.innerHTML = `<tr><td colspan="6">${error.message}</td></tr>`;
        }
    };

    const renderCustomers = (customers) => {
        if (!customerTableBody) {
            return;
        }

        if (customers.length === 0) {
            customerTableBody.innerHTML = '<tr><td colspan="6">No customers found.</td></tr>';
            return;
        }

        customerTableBody.innerHTML = customers.map((customer) => `
            <tr>
                <td>${customer.customerName} (#${customer.customerId})</td>
                <td>${customer.customerEmail || '-'}</td>
                <td><span class="pill ${customer.accountStatus === 'RESTRICTED' ? 'pill-danger' : (customer.accountStatus === 'UNDER_REVIEW' ? 'pill-warning' : '')}">${customer.accountStatus || 'ACTIVE'}</span></td>
                <td>${customer.totalOrders}</td>
                <td>${formatPrice(customer.totalSpent || 0)}</td>
                <td>
                    <button class="admin-btn" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="ACTIVE" style="padding:6px 10px; font-size:12px; margin-right:6px;">Active</button>
                    <button class="admin-btn secondary" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="UNDER_REVIEW" style="padding:6px 10px; font-size:12px; margin-right:6px;">Review</button>
                    <button class="admin-btn secondary" type="button" data-action="set-customer-status" data-customer-id="${customer.customerId}" data-status="RESTRICTED" style="padding:6px 10px; font-size:12px;">Restrict</button>
                </td>
            </tr>
        `).join('');
    };

    const renderAdminOrders = (orders) => {
        if (!adminOrdersTableBody) {
            return;
        }

        if (orders.length === 0) {
            adminOrdersTableBody.innerHTML = '<tr><td colspan="7">No orders found.</td></tr>';
            return;
        }

        adminOrdersTableBody.innerHTML = orders.map((order) => `
            <tr>
                <td>#${order.orderId}<br><small>${new Date(order.orderTimestamp).toLocaleString()}</small></td>
                <td>${order.customerName || 'Unknown'} (#${order.customerId || '-'})</td>
                <td>${order.items || '-'}</td>
                <td><span class="pill">${order.orderStatus}</span></td>
                <td><span class="pill">${order.deliveryStatus || 'PENDING'}</span><br><small>${order.deliveryAddress || '-'}</small></td>
                <td>${order.deliveryPartnerName || '-'} ${order.deliveryPartnerId ? '(#' + order.deliveryPartnerId + ')' : ''}</td>
                <td>
                    <button class="admin-btn" type="button" data-action="set-order-status" data-order-id="${order.orderId}" data-status="ACCEPTED" style="padding:6px 10px; font-size:12px; margin-right:6px;">Accept</button>
                    <button class="admin-btn secondary" type="button" data-action="set-order-status" data-order-id="${order.orderId}" data-status="REJECTED" style="padding:6px 10px; font-size:12px; margin-right:6px;">Reject</button>
                    <button class="admin-btn secondary" type="button" data-action="set-delivery-status" data-order-id="${order.orderId}" data-delivery-status="DELIVERED" style="padding:6px 10px; font-size:12px;">Delivered</button>
                </td>
            </tr>
        `).join('');
    };

    const renderDeliveryPartners = (partners) => {
        if (!deliveryPartnersTableBody) {
            return;
        }

        if (partners.length === 0) {
            deliveryPartnersTableBody.innerHTML = '<tr><td colspan="4">No delivery partners found.</td></tr>';
            return;
        }

        deliveryPartnersTableBody.innerHTML = partners.map((partner) => `
            <tr>
                <td>${partner.partnerId}</td>
                <td>${partner.partnerName}</td>
                <td>${partner.phoneNo}</td>
                <td><span class="pill ${partner.availabilityStatus === 'ON_DELIVERY' ? 'pill-warning' : ''}">${partner.availabilityStatus}</span></td>
            </tr>
        `).join('');
    };

    const renderPaymentSummary = (summary) => {
        if (!paymentSummaryBody) {
            return;
        }

        if (summary.length === 0) {
            paymentSummaryBody.innerHTML = '<tr><td colspan="3">No payment data found.</td></tr>';
            return;
        }

        paymentSummaryBody.innerHTML = summary.map((item) => `
            <tr>
                <td>${item.paymentMode || 'Unknown'}</td>
                <td>${item.totalTransactions}</td>
                <td>${formatPrice(item.totalAmount || 0)}</td>
            </tr>
        `).join('');
    };

    const refreshCustomers = async () => {
        if (!customerTableBody) {
            return;
        }

        try {
            const response = await fetch('/api/customers');
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load customers');
            }

            renderCustomers(data);
        } catch (error) {
            customerTableBody.innerHTML = `<tr><td colspan="6">${error.message}</td></tr>`;
        }
    };

    const refreshAdminOrders = async () => {
        if (!adminOrdersTableBody) {
            return;
        }

        try {
            const response = await fetch('/api/orders/admin');
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load admin orders');
            }

            renderAdminOrders(data);
        } catch (error) {
            adminOrdersTableBody.innerHTML = `<tr><td colspan="7">${error.message}</td></tr>`;
        }
    };

    const refreshDeliveryPartners = async () => {
        if (!deliveryPartnersTableBody) {
            return;
        }

        try {
            const response = await fetch('/api/delivery-partners');
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load delivery partners');
            }

            renderDeliveryPartners(data);
        } catch (error) {
            deliveryPartnersTableBody.innerHTML = `<tr><td colspan="4">${error.message}</td></tr>`;
        }
    };

    const refreshPaymentSummary = async () => {
        if (!paymentSummaryBody) {
            return;
        }

        try {
            const response = await fetch('/api/payments/summary');
            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to load payment summary');
            }

            renderPaymentSummary(data);
        } catch (error) {
            paymentSummaryBody.innerHTML = `<tr><td colspan="3">${error.message}</td></tr>`;
        }
    };

    const refreshAllAdminData = async () => {
        await Promise.all([
            refreshFraudFlags(),
            refreshCustomers(),
            refreshAdminOrders(),
            refreshDeliveryPartners(),
            refreshPaymentSummary()
        ]);
    };

    await refreshOptions();
    await refreshMenuItems();
    await refreshAllAdminData();

    menuItemForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const payload = Object.fromEntries(new FormData(menuItemForm).entries());

        if (editingItemCode !== null) {
            payload.itemCode = editingItemCode;
        }

        try {
            const isUpdate = editingItemCode !== null;
            const response = await fetch(
                editingItemCode === null ? '/api/menu-items' : `/api/menu-items/${editingItemCode}`,
                {
                method: editingItemCode === null ? 'POST' : 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to add item');
            }

            menuItemForm.reset();
            const itemCodeInput = document.getElementById('itemCode');
            if (itemCodeInput) {
                itemCodeInput.disabled = false;
            }
            editingItemCode = null;
            menuStatus.textContent = isUpdate ? 'Menu item updated successfully.' : 'Menu item added successfully.';
            await refreshMenuItems();
        } catch (error) {
            menuStatus.textContent = error.message;
        }
    });

    menuTableBody.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) {
            return;
        }

        const itemId = Number(button.dataset.id);
        const currentItems = window.__menuCatalog || [];
        const selectedItem = currentItems.find((entry) => entry.id === itemId);

        if (button.dataset.action === 'edit-item') {
            if (!selectedItem) {
                menuStatus.textContent = 'Item not found for edit.';
                return;
            }

            editingItemCode = selectedItem.id;

            const itemCodeInput = document.getElementById('itemCode');
            const itemNameInput = document.getElementById('itemName');
            const priceInput = document.getElementById('price');
            const imageUrlInput = document.getElementById('imageUrl');

            if (itemCodeInput) {
                itemCodeInput.value = String(selectedItem.id);
                itemCodeInput.disabled = true;
            }
            if (itemNameInput) {
                itemNameInput.value = selectedItem.name;
            }
            if (priceInput) {
                priceInput.value = String(selectedItem.price);
            }
            if (categorySelect && selectedItem.categoryId) {
                categorySelect.value = String(selectedItem.categoryId);
            }
            if (imageUrlInput) {
                imageUrlInput.value = selectedItem.imageUrl || '';
            }

            menuStatus.textContent = `Editing item ${selectedItem.id}. Submit to update.`;
            return;
        }

        if (button.dataset.action === 'delete-item') {
            if (!selectedItem) {
                menuStatus.textContent = 'Item not found for delete.';
                return;
            }

            const confirmed = confirm(`Delete menu item ${selectedItem.id} (${selectedItem.name})?`);
            if (!confirmed) {
                return;
            }

            try {
                const response = await fetch(`/api/menu-items/${selectedItem.id}`, {
                    method: 'DELETE'
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to delete item');
                }

                if (editingItemCode === selectedItem.id) {
                    editingItemCode = null;
                    menuItemForm.reset();
                    const itemCodeInput = document.getElementById('itemCode');
                    if (itemCodeInput) {
                        itemCodeInput.disabled = false;
                    }
                }

                menuStatus.textContent = 'Menu item deleted successfully.';
                await refreshMenuItems();
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        }
    });

    if (restaurantForm) {
        restaurantForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const payload = Object.fromEntries(new FormData(restaurantForm).entries());

            try {
                const response = await fetch('/api/restaurants', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add restaurant');
                }

                restaurantForm.reset();
                menuStatus.textContent = 'Restaurant added successfully.';
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (categoryForm) {
        categoryForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const payload = Object.fromEntries(new FormData(categoryForm).entries());

            try {
                const response = await fetch('/api/categories', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add category');
                }

                categoryForm.reset();
                menuStatus.textContent = 'Category added successfully.';
                await refreshOptions();
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (fraudScanForm) {
        fraudScanForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const payload = Object.fromEntries(new FormData(fraudScanForm).entries());
            const customerId = Number(payload.customerId);

            if (!customerId) {
                menuStatus.textContent = 'Valid customer ID is required for fraud scan.';
                return;
            }

            try {
                const response = await fetch(`/api/fraud-detection/run/${customerId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({})
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to run fraud scan');
                }

                if (data.flagged) {
                    menuStatus.textContent = `Fraud scan flagged customer ${customerId}: ${data.reasons.join(' | ')}`;
                } else {
                    menuStatus.textContent = `No fraud signal found for customer ${customerId}.`;
                }

                await refreshFraudFlags();
                fraudScanForm.reset();
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (refreshFraudButton) {
        refreshFraudButton.addEventListener('click', async () => {
            await refreshAllAdminData();
            menuStatus.textContent = 'Admin data refreshed.';
        });
    }

    if (refreshAdminDataButton) {
        refreshAdminDataButton.addEventListener('click', async () => {
            await refreshAllAdminData();
            menuStatus.textContent = 'Order, customer, delivery, and payment data refreshed.';
        });
    }

    if (assignDeliveryForm) {
        assignDeliveryForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const payload = Object.fromEntries(new FormData(assignDeliveryForm).entries());

            try {
                const response = await fetch('/api/delivery/assign', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        orderId: Number(payload.orderId),
                        partnerId: Number(payload.partnerId)
                    })
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to assign delivery partner');
                }

                menuStatus.textContent = `Delivery partner ${data.partnerId} assigned to order ${data.orderId}.`;
                assignDeliveryForm.reset();
                await refreshAllAdminData();
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (deliveryPartnerForm) {
        deliveryPartnerForm.addEventListener('submit', async (event) => {
            event.preventDefault();

            const payload = Object.fromEntries(new FormData(deliveryPartnerForm).entries());

            try {
                const response = await fetch('/api/delivery-partners', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to add delivery partner');
                }

                menuStatus.textContent = 'Delivery partner added successfully.';
                deliveryPartnerForm.reset();
                await refreshDeliveryPartners();
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (fraudTableBody) {
        fraudTableBody.addEventListener('click', async (event) => {
            const button = event.target.closest('button[data-action]');
            if (!button) {
                return;
            }

            if (button.dataset.action === 'restrict-customer') {
                const customerId = Number(button.dataset.customerId);
                try {
                    const response = await fetch(`/api/fraud-flags/${customerId}/restrict`, {
                        method: 'PUT'
                    });
                    const data = await response.json();

                    if (!response.ok) {
                        throw new Error(data.message || 'Unable to restrict customer');
                    }

                    menuStatus.textContent = `Customer ${customerId} restricted successfully.`;
                    await refreshFraudFlags();
                } catch (error) {
                    menuStatus.textContent = error.message;
                }

                return;
            }

            if (button.dataset.action === 'clear-flag') {
                const flagId = Number(button.dataset.flagId);
                try {
                    const response = await fetch(`/api/fraud-flags/${flagId}`, {
                        method: 'DELETE'
                    });
                    const data = await response.json();

                    if (!response.ok) {
                        throw new Error(data.message || 'Unable to clear fraud flag');
                    }

                    menuStatus.textContent = `Fraud flag ${flagId} cleared.`;
                    await refreshFraudFlags();
                } catch (error) {
                    menuStatus.textContent = error.message;
                }
            }
        });
    }

    if (customerTableBody) {
        customerTableBody.addEventListener('click', async (event) => {
            const button = event.target.closest('button[data-action="set-customer-status"]');
            if (!button) {
                return;
            }

            const customerId = Number(button.dataset.customerId);
            const accountStatus = button.dataset.status;

            try {
                const response = await fetch(`/api/customers/${customerId}/status`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ accountStatus })
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.message || 'Unable to update customer status');
                }

                menuStatus.textContent = `Customer ${customerId} status updated to ${accountStatus}.`;
                await Promise.all([refreshCustomers(), refreshFraudFlags()]);
            } catch (error) {
                menuStatus.textContent = error.message;
            }
        });
    }

    if (adminOrdersTableBody) {
        adminOrdersTableBody.addEventListener('click', async (event) => {
            const button = event.target.closest('button[data-action]');
            if (!button) {
                return;
            }

            const orderId = Number(button.dataset.orderId);

            if (button.dataset.action === 'set-order-status') {
                const orderStatus = button.dataset.status;

                try {
                    const response = await fetch(`/api/orders/${orderId}/status`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ orderStatus })
                    });
                    const data = await response.json();

                    if (!response.ok) {
                        throw new Error(data.message || 'Unable to update order status');
                    }

                    menuStatus.textContent = `Order ${orderId} status updated to ${orderStatus}.`;
                    await refreshAdminOrders();
                } catch (error) {
                    menuStatus.textContent = error.message;
                }

                return;
            }

            if (button.dataset.action === 'set-delivery-status') {
                const deliveryStatus = button.dataset.deliveryStatus;

                try {
                    const response = await fetch(`/api/delivery/${orderId}/status`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ deliveryStatus })
                    });
                    const data = await response.json();

                    if (!response.ok) {
                        throw new Error(data.message || 'Unable to update delivery status');
                    }

                    menuStatus.textContent = `Order ${orderId} delivery marked as ${deliveryStatus}.`;
                    await Promise.all([refreshAdminOrders(), refreshDeliveryPartners()]);
                } catch (error) {
                    menuStatus.textContent = error.message;
                }
            }
        });
    }
};

document.addEventListener('DOMContentLoaded', () => {
    (async () => {
        window.__menuCatalog = await getMenuItems();
        renderAccountPanel();
        setupCart();
        setupMenuFilters();
        setupFeaturedFoods();
        setupContactForm();
        await setupAdminPanel();
        updateCartCount();
        renderCart();
    })();
});
