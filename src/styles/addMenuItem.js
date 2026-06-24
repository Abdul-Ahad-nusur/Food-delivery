// Wait until the HTML document is fully loaded
document.addEventListener('DOMContentLoaded', async () => {

    // Get form element
    const form = document.getElementById('menuItemForm');

    // Get category dropdown element
    const categorySelect = document.getElementById('categoryId');

    // Get status message element
    const statusEl = document.getElementById('formStatus');

    // Stop execution if required elements are not found
    if (!form || !categorySelect) {
        return;
    }

    // Function to display status messages
    const setStatus = (message, isError = false) => {

        // Return if status element does not exist
        if (!statusEl) return;

        // Set message text
        statusEl.textContent = message;

        // Set text color based on message type
        statusEl.style.color = isError ? '#b42318' : '#5f6f6b';
    };

    try {

        // Fetch category data from server
        const response = await fetch('/api/admin-options');

        // Convert response to JSON
        const data = await response.json();

        // Throw error if request failed
        if (!response.ok) {
            throw new Error(
                data.message || 'Unable to load categories.'
            );
        }

        // Get categories array
        const categories = Array.isArray(data.categories)
            ? data.categories
            : [];

        // Add default option
        categorySelect.innerHTML =
            '<option value="">Select category</option>';

        // Create options for each category
        categories.forEach((category) => {

            // Create option element
            const option = document.createElement('option');

            // Set category ID as option value
            option.value = category.categoryId;

            // Set display text
            option.textContent =
                `${category.categoryName} (Restaurant ${category.restaurantId})`;

            // Add option to dropdown
            categorySelect.appendChild(option);
        });

    } catch (error) {

        // Show error message if categories cannot be loaded
        setStatus(
            error.message || 'Unable to load categories.',
            true
        );
    }

    // Listen for form submission
    form.addEventListener('submit', async (event) => {

        // Prevent page refresh
        event.preventDefault();

        // Show loading message
        setStatus('Adding menu item...');

        // Convert form data into object
        const payload = Object.fromEntries(
            new FormData(form).entries()
        );

        try {

            // Send POST request to add menu item
            const response = await fetch('/api/menu-items', {
                method: 'POST',

                // Send JSON data
                headers: {
                    'Content-Type': 'application/json'
                },

                // Convert object to JSON string
                body: JSON.stringify(payload)
            });

            // Parse response data
            const result = await response.json();

            // Throw error if request failed
            if (!response.ok) {
                throw new Error(
                    result.message || 'Failed to add menu item.'
                );
            }

            // Show success message
            setStatus('Menu item added successfully.');

            // Clear form fields
            form.reset();

        } catch (error) {

            // Show error message
            setStatus(
                error.message || 'An error occurred.',
                true
            );
        }
    });

});