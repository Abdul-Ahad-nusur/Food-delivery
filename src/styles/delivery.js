// Create an IIFE to avoid polluting global scope
(function () {

    // Get delivery partner form element
    const form = document.getElementById('deliveryPartnerForm');

    // Get partner ID input field
    const partnerInput = document.getElementById('partnerId');

    // Get refresh button
    const refreshButton = document.getElementById('refreshDeliveryOrders');

    // Get table body for available orders
    const availableOrdersTableBody = document.getElementById('availableOrdersTableBody');

    // Get table body for assigned orders
    const assignedOrdersTableBody = document.getElementById('assignedOrdersTableBody');

    // Get available order count element
    const availableOrderCount = document.getElementById('availableOrderCount');

    // Get assigned order count element
    const assignedOrderCount = document.getElementById('assignedOrderCount');

    // Get status message element
    const statusEl = document.getElementById('deliveryStatus');

    // Key used for storing partner ID in local storage
    const storageKey = 'food-delivery-partner-id';


    // Format amount as currency
    const formatMoney = (value) =>
        `$${Number(value || 0).toFixed(2)}`;


    // Convert status to readable text
    const formatStatus = (status) =>
        String(status || '')
            .toLowerCase()
            .split('_')
            .map(
                (part) =>
                    part.charAt(0).toUpperCase() + part.slice(1)
            )
            .join(' ');


    // Escape HTML special characters
    const escapeHtml = (value) =>
        String(value ?? '').replace(
            /[&<>"']/g,
            (char) => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;'
            }[char])
        );


    // Display status message
    const setStatus = (message, isError = false) => {

        // Stop if status element does not exist
        if (!statusEl) return;

        // Set message text
        statusEl.textContent = message;

        // Set color depending on error state
        statusEl.style.color =
            isError ? '#b42318' : '#5f6f6b';
    };


    // Update order count display
    const setCount = (element, count) => {

        // Stop if element does not exist
        if (!element) return;

        // Show number of orders
        element.textContent =
            `${count} order${count === 1 ? '' : 's'}`;
    };


    // Get partner ID from input or local storage
    const getPartnerId = () =>
        Number(
            partnerInput?.value ||
            localStorage.getItem(storageKey)
        );


    // Generate empty row message
    const emptyRow = (message) =>
        `<tr>
            <td colspan="7" class="delivery-empty">
                ${escapeHtml(message)}
            </td>
        </tr>`;


    // Render available orders table
    const renderAvailableOrders = (orders) => {

        // Stop if table body does not exist
        if (!availableOrdersTableBody) return;

        // Update count
        setCount(
            availableOrderCount,
            orders.length
        );

        // Show message if there are no orders
        if (!orders.length) {

            availableOrdersTableBody.innerHTML =
                emptyRow(
                    'No accepted orders are waiting for pickup.'
                );

            return;
        }

        // Create rows for all available orders
        availableOrdersTableBody.innerHTML =
            orders.map((order) => `
                <tr>
                    <td>
                        #${order.orderId}
                        <br>
                        <small>
                            ${new Date(order.orderTimestamp).toLocaleString()}
                        </small>
                    </td>

                    <td>
                        ${escapeHtml(order.customerName || 'Unknown')}
                        <br>
                        <small>
                            #${escapeHtml(order.customerId || '-')}
                        </small>
                    </td>

                    <td>
                        ${escapeHtml(order.customerPhone || '-')}
                    </td>

                    <td>
                        ${escapeHtml(order.items || '-')}
                    </td>

                    <td>
                        ${escapeHtml(order.deliveryAddress || '-')}
                    </td>

                    <td>
                        ${formatMoney(order.totalAmount)}
                    </td>

                    <td>
                        <button
                            class="delivery-btn"
                            type="button"
                            data-action="pick"
                            data-order-id="${order.orderId}"
                        >
                            Pick Order
                        </button>
                    </td>
                </tr>
            `).join('');
    };


    // Render assigned orders table
    const renderAssignedOrders = (orders) => {

        // Stop if table body does not exist
        if (!assignedOrdersTableBody) return;

        // Update order count
        setCount(
            assignedOrderCount,
            orders.length
        );

        // Show empty message if no assigned orders
        if (!orders.length) {

            assignedOrdersTableBody.innerHTML =
                emptyRow(
                    'You have no assigned delivery orders.'
                );

            return;
        }

        // Create rows for assigned orders
        assignedOrdersTableBody.innerHTML =
            orders.map((order) => `
                <tr>

                    <td>
                        #${order.orderId}
                        <br>
                        <small>
                            ${new Date(order.orderTimestamp).toLocaleString()}
                        </small>
                    </td>

                    <td>
                        ${escapeHtml(order.customerName || 'Unknown')}
                    </td>

                    <td>
                        ${escapeHtml(order.customerPhone || '-')}
                    </td>

                    <td>
                        ${escapeHtml(order.items || '-')}
                    </td>

                    <td>
                        ${escapeHtml(order.deliveryAddress || '-')}
                    </td>

                    <td>
                        <span class="delivery-status">
                            ${formatStatus(order.deliveryStatus)}
                        </span>
                    </td>

                    <td>

                        <!-- Confirm delivery button -->
                        <button
                            class="delivery-btn"
                            type="button"
                            data-action="delivered"
                            data-order-id="${order.orderId}"
                        >
                            Confirm Delivery
                        </button>

                        <!-- Reject order button -->
                        <button
                            class="delivery-btn secondary"
                            type="button"
                            data-action="reject"
                            data-order-id="${order.orderId}"
                        >
                            Reject
                        </button>

                    </td>

                </tr>
            `).join('');
    };


    // Helper function for API requests
    const fetchJson = async (url, options) => {

        // Send request
        const response = await fetch(url, options);

        // Parse response JSON
        const data =
            await response.json().catch(() => ({}));

        // Throw error if request failed
        if (!response.ok) {

            throw new Error(
                data.message || 'Request failed.'
            );
        }

        // Return response data
        return data;
    };

})();