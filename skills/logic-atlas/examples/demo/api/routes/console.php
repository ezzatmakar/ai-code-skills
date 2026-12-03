<?php

use App\Models\Order;
use Illuminate\Support\Facades\Schedule;

// Every hour, orders that the warehouse has given a tracking number are
// marked as shipped.
Schedule::call(function () {
    Order::where('status', 'paid')
        ->whereNotNull('tracking_number')
        ->update(['status' => 'shipped']);
})->hourly()->name('mark-orders-shipped');
