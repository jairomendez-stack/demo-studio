#!/bin/bash
# Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc.
#
# The contents of this file and all related materials provided herein (the "Product")
# may not be used except pursuant to a separate written agreement signed by a duly
# authorized officer of Niobium Microsystems, Inc. (a "License Agreement").
#
# Without limiting the foregoing, you may not, at any time or for any reason,
# directly or indirectly, in whole or in part: (i) copy, modify, or create
# derivative works of the Product; (ii) rent, lease, lend, sell, sublicense,
# assign, distribute, publish, transfer, or otherwise make available the Product;
# (iii) reverse engineer, disassemble, decompile, decode, or adapt the Product;
# or (iv) remove any proprietary notices from the Product.

# The example script for Demo Studio's terminal demo: greets, then works for a while (sleep seconds, $1).
echo "hello from $(basename "$0")"
secs=${1:-2}
for i in $(seq 1 "$secs"); do sleep 1; echo "working... $i/$secs"; done
echo "done in $secs s"
